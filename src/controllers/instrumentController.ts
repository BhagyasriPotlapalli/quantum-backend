import type { FastifyRequest } from "fastify";
import { z } from "zod";
import * as instrumentService from "../services/instrumentService.js";
import { ok } from "../utils/response.js";

const expiriesQuerySchema = z.object({
  symbol: z.string().trim().min(1).max(40),
  broker: z.enum(["kotak", "dhan", "zerodha", "ashlar"]).default("kotak"),
});

const strikesQuerySchema = z.object({
  symbol: z.string().trim().min(1).max(40),
  expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  broker: z.enum(["kotak", "dhan", "zerodha", "ashlar"]).default("kotak"),
});

export const getExpiries = async (request: FastifyRequest) => {
  const query = expiriesQuerySchema.parse(request.query);
  const result = await instrumentService.getExpiries(query.broker, query.symbol);
  return ok(result.fromCache ? "Expiries loaded (cache)" : "Expiries loaded", {
    symbol: result.symbol,
    broker: result.broker,
    expiries: result.expiries,
  });
};

export const getStrikes = async (request: FastifyRequest) => {
  const query = strikesQuerySchema.parse(request.query);
  const result = await instrumentService.getStrikes(query.broker, query.symbol, query.expiry);
  return ok(result.fromCache ? "Strikes loaded (cache)" : "Strikes loaded", {
    symbol: result.symbol,
    expiry: result.expiry,
    broker: result.broker,
    strikes: result.strikes,
  });
};
