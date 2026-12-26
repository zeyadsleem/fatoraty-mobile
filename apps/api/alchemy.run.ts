// Alchemy local-state deploy (token has no Secrets Store permission)
import alchemy from "alchemy";
import { Worker } from "alchemy/cloudflare";
const app = await alchemy("fatoraty", { stateStore: alchemy.localState() });
export const api = await Worker("api", { entrypoint: "./src/index.ts", compatibilityDate: "2026-12-01" });
await app.finalize();
