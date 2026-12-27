import { z } from "zod";
import type { OptionTick } from "../services/optionChainService.js";

export const wsClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("auth"), token: z.string().min(1) }),
  z.object({ type: z.literal("ping"), request_id: z.string().max(64).optional() }),
  z.object({
    type: z.literal("subscribe_chain"),
    symbol: z.string().trim().min(1).max(40),
    expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    request_id: z.string().max(64).optional(),
  }),
  z.object({
    type: z.literal("unsubscribe_chain"),
    subscription_id: z.string().min(1).max(64),
    request_id: z.string().max(64).optional(),
  }),
]);

export type WsClientMessage = z.infer<typeof wsClientMessageSchema>;

export type WsServerMessage =
  | { type: "authenticated"; user_id: string }
  | { type: "pong"; request_id?: string; server_time: string }
  | {
      type: "chain_snapshot";
      subscription_id: string;
      symbol: string;
      expiry: string;
      ticks: OptionTick[];
      request_id?: string;
    }
  | { type: "chain_delta"; symbol: string; expiry: string; ticks: OptionTick[] }
  | { type: "unsubscribed"; subscription_id: string; request_id?: string }
  | { type: "error"; code: string; message: string; request_id?: string };
