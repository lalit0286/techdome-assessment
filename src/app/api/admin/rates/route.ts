import { z } from "zod";
import { route } from "@/server/lib/http";
import { rateGrid, saveRateGrid } from "@/server/services/masters";

export const GET = route({ roles: ["ADMIN"] }, async () => ({ rows: await rateGrid() }));
export const PUT = route(
  {
    roles: ["ADMIN"],
    body: z.object({
      rows: z.array(
        z.object({
          serviceId: z.number().int().positive(),
          maxDiscountPctBp: z.number().int().min(0).max(10000),
          rates: z.record(z.string(), z.number().int().min(0)),
        }),
      ),
    }),
  },
  async ({ body, user }) => {
    await saveRateGrid(body.rows, user.id);
    return { rows: await rateGrid() };
  },
);
