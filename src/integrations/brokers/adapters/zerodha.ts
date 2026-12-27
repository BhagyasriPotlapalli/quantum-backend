import { ServiceUnavailableError } from "../../../utils/appError.js";
import type { BrokerAdapter, BrokerGrant, BrokerMetadata, BrokerSession } from "../types.js";

export class ZerodhaAdapter implements BrokerAdapter {
  public readonly broker = "zerodha" as const;
  public readonly productionEnabled = true;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "Zerodha Kite",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "user_id",
      requiredCredentialFields: ["api_key", "api_secret"],
    };
  }

  async connect(
    _credentials: Record<string, unknown>,
    _connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    throw new ServiceUnavailableError(
      "Zerodha Kite OAuth callback handshake is scaffolded; wire Kite request_token exchange before enabling live connect.",
      "BROKER_ADAPTER_NOT_IMPLEMENTED",
    );
  }

  async disconnect(_session?: BrokerSession): Promise<void> {
    // Release Kite session/ticker resources once live adapter is enabled.
  }
}
