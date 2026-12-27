import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  createBrokerAccount,
  deleteBrokerAccount,
  listBrokerAccounts,
  listBrokerProviders,
  setDefaultBrokerAccount,
} from "../services/brokerService.js";
import { ok } from "../utils/response.js";

const createBrokerAccountSchema = z.object({
  broker_code: z.enum(["kotak", "dhan", "zerodha", "ashlar"]),
  account_name: z.string().trim().min(2).max(100),
  broker_client_id: z.string().trim().min(1).max(100).optional(),
  credentials: z.record(z.string(), z.unknown()),
  set_default: z.boolean().default(false),
});

const accountIdParamsSchema = z.object({
  accountId: z.string().regex(/^\d+$/),
});

export const listProviders = async () => {
  return ok("Broker providers loaded", listBrokerProviders());
};

export const listAccounts = async (request: FastifyRequest) => {
  const data = await listBrokerAccounts(BigInt(request.auth!.userId));
  return ok("Broker accounts loaded", data);
};

export const createAccount = async (request: FastifyRequest, reply: FastifyReply) => {
  const body = createBrokerAccountSchema.parse(request.body);
  const data = await createBrokerAccount(BigInt(request.auth!.userId), body);
  reply.code(201);
  return ok("Broker account saved", data);
};

export const setDefault = async (request: FastifyRequest) => {
  const params = accountIdParamsSchema.parse(request.params);
  const data = await setDefaultBrokerAccount(
    BigInt(request.auth!.userId),
    BigInt(params.accountId),
  );
  return ok("Default broker updated", data);
};

export const deleteAccount = async (request: FastifyRequest) => {
  const params = accountIdParamsSchema.parse(request.params);
  const data = await deleteBrokerAccount(BigInt(request.auth!.userId), BigInt(params.accountId));
  return ok("Broker account removed", data);
};
