import { parentPort, workerData } from "node:worker_threads";
import { handleTask } from "./kernels.ts";
try { parentPort!.postMessage({ ok: true, value: handleTask(workerData.bench, workerData.payload) }); }
catch (e) { parentPort!.postMessage({ ok: false, error: String(e) }); }
