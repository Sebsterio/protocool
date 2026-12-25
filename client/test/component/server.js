import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";

// Every test declares the requests it expects with server.use(...). Only this one is answered for all: the editor and the
// Public list of a signed-in user always ask for it, and most tests are about something else.
export const server = setupServer(
	http.get("*/api/library/mine", () => HttpResponse.json({ published: [], max: 5 }))
);
