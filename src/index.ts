import { VncServer } from "./VNC/VncServer.js";

(async () => {
    const s = new VncServer("", 5904, "T!T@N-VNC");
    await s.start()
})()
