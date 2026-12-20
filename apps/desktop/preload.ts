import { contextBridge, ipcRenderer } from "electron";
import { type Bridge, request, response } from "../../packages/protocol/index.ts";

const bridge: Bridge = {
  run: async (input) => response.parse(await ipcRenderer.invoke("bolter:run", request.parse(input))),
  listen: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("bolter:changed", listener);
    return () => {
      ipcRenderer.removeListener("bolter:changed", listener);
    };
  },
};
contextBridge.exposeInMainWorld("bolter", bridge);
