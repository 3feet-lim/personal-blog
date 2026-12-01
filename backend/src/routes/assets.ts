import { Hono } from "hono";
import { currentUser, requireFamilyAccess } from "../auth.ts";
import { ApiError } from "../errors.ts";
import type { AppEnv, Deps } from "../types.ts";

export function assetRoutes(deps: Deps) {
  return new Hono<AppEnv>().get("/api/assets/:id/content", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id)) throw new ApiError(422, "Invalid asset id.");

    const { rows } = await deps.db.query<{ object_key: string; mime_type: string; visibility: string }>(
      "SELECT object_key, mime_type, visibility FROM assets WHERE id = $1",
      [id],
    );
    const asset = rows[0];
    if (!asset) throw new ApiError(404, "Asset not found.");
    if (asset.visibility === "private") requireFamilyAccess(await currentUser(c, deps));

    const content = await deps.storage.download(asset.object_key);
    return c.body(content as Uint8Array<ArrayBuffer>, 200, { "Content-Type": asset.mime_type });
  });
}
