import { ServiceUnavailableError } from "../../../utils/appError.js";
import type { BrokerAdapter, BrokerGrant, BrokerMetadata, BrokerSession } from "../types.js";

export class KotakAdapter implements BrokerAdapter {
  public readonly broker = "kotak" as const;
  public readonly productionEnabled = true;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "Kotak Neo",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "ucc",
      requiredCredentialFields: ["consumer_key", "mobile_number", "ucc", "mpin"],
    };
  }

  async connect(
    _credentials: Record<string, unknown>,
    _connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    throw new ServiceUnavailableError(
      "Kotak Neo live login handshake is scaffolded; wire Kotak Trade API TOTP/MPIN exchange before enabling live connect.",
      "BROKER_ADAPTER_NOT_IMPLEMENTED",
    );
  }

  async disconnect(_session?: BrokerSession): Promise<void> {
    // Release Kotak WebSocket/session resources once live adapter is enabled.
  }
}
