import { parentPort } from "node:worker_threads";
import { prepareDoc } from "../prepare/prepare-doc.js";
import { isPrepareRequest } from "../prepare/worker-messages.js";
import { countSpellings } from "./count-spellings.js";

const port = parentPort;
if (port !== null) {
  port.on("message", (message: unknown) => {
    if (!isPrepareRequest(message)) return;
    const doc = prepareDoc(message.text, message.syntax);
    const result =
      doc.kind === "skipped"
        ? { kind: "skipped", reason: doc.reason }
        : { kind: "counted", spellings: countSpellings(doc) };
    port.postMessage({ type: "result", id: message.id, result });
  });
  port.postMessage({ type: "ready" });
}
