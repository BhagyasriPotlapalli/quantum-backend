import { and, eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { riskSettings } from "../models/riskSettingsModel.js";

export async function getRiskSettings(userId: bigint, mode: "PAPER" | "LIVE") {
  const [row] = await db
    .select()
    .from(riskSettings)
    .where(and(eq(riskSettings.userId, userId), eq(riskSettings.mode, mode)))
    .limit(1);

  return {
    mode,
    lots: row?.lots ?? 1,
    stop_loss: row?.stopLoss ?? "1.0000",
    stop_loss_limit_gap: row?.stopLossLimitGap ?? "2.0000",
    trailing_stop_loss: row?.trailingStopLoss ?? "1.0000",
    manual_trailing: row?.manualTrailing ?? "1.0000",
    target_enabled: row?.targetEnabled ?? false,
    target: row?.target ?? "1.0000",
  };
}

export async function upsertRiskSettings(
  userId: bigint,
  input: {
    mode: "PAPER" | "LIVE";
    lots: number;
    stop_loss: number;
    stop_loss_limit_gap: number;
    trailing_stop_loss: number;
    manual_trailing: number;
    target_enabled: boolean;
    target: number;
  },
) {
  const now = new Date();
  const [saved] = await db
    .insert(riskSettings)
    .values({
      userId,
      mode: input.mode,
      lots: input.lots,
      stopLoss: input.stop_loss.toFixed(4),
      stopLossLimitGap: input.stop_loss_limit_gap.toFixed(4),
      trailingStopLoss: input.trailing_stop_loss.toFixed(4),
      manualTrailing: input.manual_trailing.toFixed(4),
      targetEnabled: input.target_enabled,
      target: input.target.toFixed(4),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [riskSettings.userId, riskSettings.mode],
      set: {
        lots: input.lots,
        stopLoss: input.stop_loss.toFixed(4),
        stopLossLimitGap: input.stop_loss_limit_gap.toFixed(4),
        trailingStopLoss: input.trailing_stop_loss.toFixed(4),
        manualTrailing: input.manual_trailing.toFixed(4),
        targetEnabled: input.target_enabled,
        target: input.target.toFixed(4),
        updatedAt: now,
      },
    })
    .returning();

  return {
    mode: saved!.mode,
    lots: saved!.lots,
    stop_loss: saved!.stopLoss,
    stop_loss_limit_gap: saved!.stopLossLimitGap,
    trailing_stop_loss: saved!.trailingStopLoss,
    manual_trailing: saved!.manualTrailing,
    target_enabled: saved!.targetEnabled,
    target: saved!.target,
  };
}
