// Clears the device whatever it holds, as a logout does when nothing changes meanwhile.
import { readDevice } from "@/data/device.ts";
import { clearLocalData } from "@/sync/sync-service.ts";

export const clearDevice = async () => clearLocalData(await readDevice(), "all");
