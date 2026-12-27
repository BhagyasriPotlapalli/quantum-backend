import type { FastifyRequest } from "fastify";
import { getWallet as fetchWallet } from "../services/walletService.js";
import { ok } from "../utils/response.js";

export const getWallet = async (request: FastifyRequest) => {
  const data = await fetchWallet(BigInt(request.auth!.userId));
  return ok("Wallet loaded", data);
};
