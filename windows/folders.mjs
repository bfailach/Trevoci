// Where Windows keeps an app's files: `roaming` for what is worth a backup, `local` for the rest.

import { homedir } from "node:os";
import { join } from "node:path";

export const roaming = process.env.APPDATA ?? join(homedir(), ".config");
export const local = process.env.LOCALAPPDATA ?? join(homedir(), ".cache");
