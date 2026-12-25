// Zod for every schema here. It compiles its parsers with `new Function`, and first tries whether that is allowed. The
// app's Content Security Policy blocks it, so in a browser each start reported a violation, and Zod went on without
// compiling. This skips the try there. The server goes on compiling. Set before any schema exists, so import `z` from here.
import { z } from "zod";

if ("window" in globalThis) z.config({ jitless: true });

export { z };
