import { httpApi } from "./http-api";
import type { TerraLensApi } from "./adapter";

/**
 * The web app has exactly one network implementation. There is no mock backend
 * and no fallback to browser-storage state for integration work.
 */
export const api: TerraLensApi = httpApi;

export type * from "./types";
