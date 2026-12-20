#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <pthread.h>
#include <libportal/portal.h>
#include <pipewire/pipewire.h>
#include <spa/param/video/format-utils.h>
#include <spa/param/buffers.h>

typedef struct
{
    int32_t left;
    int32_t top;
    int32_t right;
    int32_t bottom;
} Rect;

static struct
{
    GMainLoop *glib_loop;
    pthread_t glib_thread;
    XdpSession *session;

    struct pw_thread_loop *pw_loop;
    struct pw_context *pw_context;
    struct pw_core *pw_core;
    struct pw_stream *stream;
    struct spa_hook stream_listener;
    struct spa_video_info_raw format;

    uint8_t *frame_buffer;
    size_t buffer_size;
    int width;
    int height;
    int format_negotiated;
    int has_first_frame;
    int failed;
    pthread_mutex_t mutex;
} state = {0};

static void on_param_changed(void *userdata, uint32_t id, const struct spa_pod *param)
{
    if (param == NULL || id != SPA_PARAM_Format)
        return;

    uint32_t media_type, media_subtype;
    if (spa_format_parse(param, &media_type, &media_subtype) < 0)
        return;
    if (media_type != SPA_MEDIA_TYPE_video || media_subtype != SPA_MEDIA_SUBTYPE_raw)
        return;

    struct spa_video_info_raw fmt = {0};
    if (spa_format_video_raw_parse(param, &fmt) < 0)
        return;

    pthread_mutex_lock(&state.mutex);
    state.format = fmt;
    state.width = fmt.size.width;
    state.height = fmt.size.height;
    state.buffer_size = (size_t)state.width * (size_t)state.height * 4;
    state.frame_buffer = realloc(state.frame_buffer, state.buffer_size);
    if (state.frame_buffer)
    {
        memset(state.frame_buffer, 0, state.buffer_size);
        state.format_negotiated = 1;
    }
    pthread_mutex_unlock(&state.mutex);

    // explicit tell compositor, what we use buffers CPU-memory (MemPtr / MemFd)
    uint8_t params_buffer[1024];
    struct spa_pod_builder b = SPA_POD_BUILDER_INIT(params_buffer, sizeof(params_buffer));
    const struct spa_pod *params[1];
    params[0] = spa_pod_builder_add_object(&b,
                                           SPA_TYPE_OBJECT_ParamBuffers, SPA_PARAM_Buffers,
                                           SPA_PARAM_BUFFERS_dataType, SPA_POD_CHOICE_FLAGS_Int((1 << SPA_DATA_MemPtr) | (1 << SPA_DATA_MemFd)));

    pw_stream_update_params(state.stream, params, 1);
}

static void on_process(void *userdata)
{
    struct pw_buffer *b = pw_stream_dequeue_buffer(state.stream);
    if (!b)
        return;

    struct spa_buffer *buf = b->buffer;
    if (buf->n_datas > 0 && buf->datas[0].data != NULL && buf->datas[0].chunk != NULL)
    {
        uint8_t *src = (uint8_t *)buf->datas[0].data + buf->datas[0].chunk->offset;
        uint32_t chunk_size = buf->datas[0].chunk->size;
        int32_t stride = buf->datas[0].chunk->stride;

        pthread_mutex_lock(&state.mutex);
        if (state.format_negotiated && state.frame_buffer && chunk_size > 0)
        {
            size_t row_bytes = (size_t)state.width * 4;
            if (stride <= 0)
                stride = (int32_t)row_bytes;

            if ((size_t)stride == row_bytes)
            {
                size_t copy_size = chunk_size < state.buffer_size ? chunk_size : state.buffer_size;
                memcpy(state.frame_buffer, src, copy_size);
                state.has_first_frame = 1;
            }
            else if ((size_t)stride > row_bytes)
            {
                size_t max_rows = chunk_size / (size_t)stride;
                size_t rows = (size_t)state.height < max_rows ? (size_t)state.height : max_rows;
                for (size_t y = 0; y < rows; y++)
                {
                    memcpy(state.frame_buffer + y * row_bytes, src + y * (size_t)stride, row_bytes);
                }
                if (rows > 0)
                    state.has_first_frame = 1;
            }
        }
        pthread_mutex_unlock(&state.mutex);
    }

    pw_stream_queue_buffer(state.stream, b);
}

static void on_state_changed(void *userdata, enum pw_stream_state old, enum pw_stream_state new_state, const char *error)
{
    if (new_state == PW_STREAM_STATE_ERROR)
    {
        fprintf(stderr, "PipeWire stream error: %s\n", error ? error : "unknown");
        pthread_mutex_lock(&state.mutex);
        state.failed = 1;
        pthread_mutex_unlock(&state.mutex);
    }
}

static const struct pw_stream_events stream_events = {
    PW_VERSION_STREAM_EVENTS,
    .state_changed = on_state_changed,
    .param_changed = on_param_changed,
    .process = on_process,
};

static void start_pipewire(int pw_fd, uint32_t node_id)
{
    pw_init(NULL, NULL);
    state.pw_loop = pw_thread_loop_new("vnc-pw-loop", NULL);
    pw_thread_loop_start(state.pw_loop);

    pw_thread_loop_lock(state.pw_loop);

    state.pw_context = pw_context_new(pw_thread_loop_get_loop(state.pw_loop), NULL, 0);
    state.pw_core = pw_context_connect_fd(state.pw_context, pw_fd, NULL, 0);

    state.stream = pw_stream_new(state.pw_core, "NodeVNC-ScreenCast",
                                 pw_properties_new(
                                     PW_KEY_MEDIA_TYPE, "Video",
                                     PW_KEY_MEDIA_CATEGORY, "Capture",
                                     PW_KEY_MEDIA_ROLE, "Screen",
                                     NULL));

    pw_stream_add_listener(state.stream, &state.stream_listener, &stream_events, NULL);

    uint8_t buffer[1024];
    struct spa_pod_builder b = SPA_POD_BUILDER_INIT(buffer, sizeof(buffer));
    const struct spa_pod *params[1];
    params[0] = spa_pod_builder_add_object(&b,
                                           SPA_TYPE_OBJECT_Format, SPA_PARAM_EnumFormat,
                                           SPA_FORMAT_mediaType, SPA_POD_Id(SPA_MEDIA_TYPE_video),
                                           SPA_FORMAT_mediaSubtype, SPA_POD_Id(SPA_MEDIA_SUBTYPE_raw),
                                           SPA_FORMAT_VIDEO_format, SPA_POD_CHOICE_ENUM_Id(2, SPA_VIDEO_FORMAT_BGRx, SPA_VIDEO_FORMAT_BGRA),
                                           SPA_FORMAT_VIDEO_size, SPA_POD_CHOICE_RANGE_Rectangle(&SPA_RECTANGLE(1920, 1080), &SPA_RECTANGLE(1, 1), &SPA_RECTANGLE(8192, 8192)),
                                           SPA_FORMAT_VIDEO_framerate, SPA_POD_CHOICE_RANGE_Fraction(&SPA_FRACTION(30, 1), &SPA_FRACTION(0, 1), &SPA_FRACTION(144, 1)));

    pw_stream_connect(state.stream, PW_DIRECTION_INPUT, node_id,
                      PW_STREAM_FLAG_AUTOCONNECT | PW_STREAM_FLAG_MAP_BUFFERS, params, 1);

    pw_thread_loop_unlock(state.pw_loop);
}

static void on_session_started(GObject *source, GAsyncResult *res, gpointer user_data)
{
    XdpSession *session = XDP_SESSION(source);
    g_autoptr(GError) error = NULL;
    if (!xdp_session_start_finish(session, res, &error))
    {
        pthread_mutex_lock(&state.mutex);
        state.failed = 1;
        pthread_mutex_unlock(&state.mutex);
        g_main_loop_quit(state.glib_loop);
        return;
    }

    GVariant *streams = xdp_session_get_streams(session);
    uint32_t node_id = 0;
    GVariantIter iter;
    g_variant_iter_init(&iter, streams);
    g_variant_iter_next(&iter, "(ua{sv})", &node_id, NULL);

    int pw_fd = xdp_session_open_pipewire_remote(session);
    if (pw_fd < 0)
    {
        pthread_mutex_lock(&state.mutex);
        state.failed = 1;
        pthread_mutex_unlock(&state.mutex);
        g_main_loop_quit(state.glib_loop);
        return;
    }

    start_pipewire(pw_fd, node_id);
}

static void on_screencast_created(GObject *source, GAsyncResult *res, gpointer user_data)
{
    XdpPortal *portal = XDP_PORTAL(source);
    g_autoptr(GError) error = NULL;
    state.session = xdp_portal_create_screencast_session_finish(portal, res, &error);
    if (!state.session)
    {
        pthread_mutex_lock(&state.mutex);
        state.failed = 1;
        pthread_mutex_unlock(&state.mutex);
        g_main_loop_quit(state.glib_loop);
        return;
    }
    xdp_session_start(state.session, NULL, NULL, on_session_started, NULL);
}

static void *glib_thread_func(void *arg)
{
    state.glib_loop = g_main_loop_new(NULL, FALSE);
    g_autoptr(XdpPortal) portal = xdp_portal_new();

    xdp_portal_create_screencast_session(
        portal,
        XDP_OUTPUT_MONITOR,
        XDP_SCREENCAST_FLAG_NONE,
        XDP_CURSOR_MODE_EMBEDDED,
        XDP_PERSIST_MODE_TRANSIENT,
        NULL, NULL, on_screencast_created, NULL);

    g_main_loop_run(state.glib_loop);
    return NULL;
}

// exported functions koffi ---

int init_capture(Rect *rect)
{
    memset(&state, 0, sizeof(state));
    pthread_mutex_init(&state.mutex, NULL);
    pthread_create(&state.glib_thread, NULL, glib_thread_func, NULL);

    // Ждем до 30 секунд: подтверждение портала + приход ПЕРВОГО непустого кадра
    for (int i = 0; i < 300; i++)
    {
        pthread_mutex_lock(&state.mutex);
        int ready = state.has_first_frame;
        int failed = state.failed;
        int w = state.width;
        int h = state.height;
        pthread_mutex_unlock(&state.mutex);

        if (failed)
            return -2;

        if (ready)
        {
            rect->left = 0;
            rect->top = 0;
            rect->right = w;
            rect->bottom = h;
            return 0;
        }
        g_usleep(100000);
    }
    return -1;
}

int capture_frame(uint8_t *buffer, int buffer_size)
{
    if (!buffer)
        return -1;

    pthread_mutex_lock(&state.mutex);
    if (!state.has_first_frame || state.failed || !state.frame_buffer)
    {
        pthread_mutex_unlock(&state.mutex);
        return -1;
    }
    size_t to_copy = (size_t)buffer_size < state.buffer_size ? (size_t)buffer_size : state.buffer_size;
    memcpy(buffer, state.frame_buffer, to_copy);
    pthread_mutex_unlock(&state.mutex);
    return 0;
}

void cleanup_capture(void)
{
    if (state.pw_loop)
    {
        pw_thread_loop_lock(state.pw_loop);
        if (state.stream)
        {
            pw_stream_destroy(state.stream);
            state.stream = NULL;
        }
        if (state.pw_core)
        {
            pw_core_disconnect(state.pw_core);
            state.pw_core = NULL;
        }
        if (state.pw_context)
        {
            pw_context_destroy(state.pw_context);
            state.pw_context = NULL;
        }
        pw_thread_loop_unlock(state.pw_loop);

        pw_thread_loop_stop(state.pw_loop);
        pw_thread_loop_destroy(state.pw_loop);
        state.pw_loop = NULL;
        pw_deinit();
    }

    if (state.session)
    {
        xdp_session_close(state.session);
        g_object_unref(state.session);
        state.session = NULL;
    }
    if (state.glib_loop)
    {
        g_main_loop_quit(state.glib_loop);
        pthread_join(state.glib_thread, NULL);
        g_main_loop_unref(state.glib_loop);
        state.glib_loop = NULL;
    }
    free(state.frame_buffer);
    pthread_mutex_destroy(&state.mutex);
    memset(&state, 0, sizeof(state));
}