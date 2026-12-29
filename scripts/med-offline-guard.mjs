// Synthetic tests must never contact an external service.
import { Socket } from "node:net";
const blocked = () => { throw new Error("Network disabled in Med Manager checks"); };
Socket.prototype.connect = blocked;
globalThis.fetch = blocked;
