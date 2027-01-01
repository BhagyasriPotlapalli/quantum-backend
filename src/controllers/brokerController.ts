import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  createBrokerAccount,
  createBrokerFromPayload,
  deleteBroker,
  deleteBrokerAccount,
  getBrokersMetadata,
  getUserBrokersDetails,
  listBrokerAccounts,
  listBrokerProviders,
  setDefaultBroker,
  setDefaultBrokerAccount,
  updateBroker,
} from "../services/brokerService.js";
import { AppError } from "../utils/appError.js";
import { ok } from "../utils/response.js";

const createBrokerAccountSchema = z.object({
  broker_code: z.enum(["kotak", "dhan", "zerodha", "ashlar"]),
  account_name: z.string().trim().min(2).max(100),
  broker_client_id: z.string().trim().min(1).max(100).optional(),
  credentials: z.record(z.string(), z.unknown()),
  set_default: z.boolean().default(false),
});

const createBrokerSchema = z.object({
  user_id: z.union([z.string(), z.number()]).optional(),
  broker_name: z.string().trim().min(1).max(100),
  broker_id: z.string().trim().min(1).max(100).optional(),
  account_name: z.string().trim().min(2).max(100).optional(),
  broker_data: z.record(z.string(), z.unknown()),
  is_default: z.boolean().optional(),
  set_default: z.boolean().optional(),
});

const updateBrokerSchema = z.object({
  brokerId: z.union([z.string(), z.number()]).optional(),
  broker_id: z.string().trim().min(1).max(100).optional(),
  account_name: z.string().trim().min(2).max(100).optional(),
  broker_data: z.record(z.string(), z.unknown()).optional(),
  is_default: z.boolean().optional(),
});

const accountIdParamsSchema = z.object({
  accountId: z.string().regex(/^\d+$/),
});

function resolveBrokerId(request: FastifyRequest): bigint {
  const params = request.params as { brokerId?: string } | undefined;
  const query = request.query as { brokerId?: string } | undefined;
  const body = (request.body ?? {}) as { brokerId?: string | number };

  const raw = params?.brokerId ?? query?.brokerId ?? body.brokerId;
  const str = raw !== undefined && raw !== null ? String(raw).trim() : "";
  if (!/^\d+$/.test(str)) {
    throw new AppError("A valid numeric brokerId is required", 422, "INVALID_BROKER_ID");
  }
  return BigInt(str);
}

export const getMetadata = async (request: FastifyRequest) => {
  const data = await getBrokersMetadata(BigInt(request.auth!.userId));
  return {
    error_code: null,
    success: true as const,
    message: "Brokers retrieved successfully.",
    data,
  };
};

export const getUserBrokers = async (request: FastifyRequest) => {
  const data = await getUserBrokersDetails(BigInt(request.auth!.userId));
  return {
    error_code: null,
    success: true as const,
    message: "Broker accounts fetched successfully",
    data,
  };
};

export const createBroker = async (request: FastifyRequest, reply: FastifyReply) => {
  const body = createBrokerSchema.parse(request.body);
  const data = await createBrokerFromPayload(BigInt(request.auth!.userId), {
    broker_name: body.broker_name,
    broker_id: body.broker_id,
    account_name: body.account_name,
    broker_data: body.broker_data,
    is_default: body.is_default ?? body.set_default ?? false,
  });
  reply.code(201);
  return ok("Broker created successfully", data);
};

export const setDefaultByBrokerId = async (request: FastifyRequest) => {
  const brokerId = resolveBrokerId(request);
  const data = await setDefaultBroker(BigInt(request.auth!.userId), brokerId);
  return ok("Default broker updated successfully", data);
};

export const deleteByBrokerId = async (request: FastifyRequest) => {
  const brokerId = resolveBrokerId(request);
  const data = await deleteBroker(BigInt(request.auth!.userId), brokerId);
  return ok("Broker deleted successfully", data);
};

export const updateByBrokerId = async (request: FastifyRequest) => {
  const brokerId = resolveBrokerId(request);
  const body = updateBrokerSchema.parse(request.body ?? {});
  const data = await updateBroker(BigInt(request.auth!.userId), brokerId, {
    broker_id: body.broker_id,
    account_name: body.account_name,
    broker_data: body.broker_data,
    is_default: body.is_default,
  });
  return ok("Broker data updated successfully", data);
};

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
