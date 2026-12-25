/** The version of this build, such as "0.9.14" (scripts/version.sh), or "dev" for one that CI didn't make for `main`. */
export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION || "dev";
