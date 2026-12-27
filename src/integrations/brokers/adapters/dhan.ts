import { ServiceUnavailableError } from "../../../utils/appError.js";
import type { BrokerAdapter, BrokerGrant, BrokerMetadata, BrokerSession } from "../types.js";

export class DhanAdapter implements BrokerAdapter {
  public readonly broker = "dhan" as const;
  public readonly productionEnabled = false;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "DhanHQ",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "client_id",
      requiredCredentialFields: ["client_id", "access_token"],
    };
  }

  async connect(
    _credentials: Record<string, unknown>,
    _connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    throw new ServiceUnavailableError(
      "DhanHQ live login handshake is scaffolded; wire DhanHQ API before enabling live connect.",
      "BROKER_ADAPTER_NOT_IMPLEMENTED",
    );
  }

  async disconnect(_session?: BrokerSession): Promise<void> {
    // Release DhanHQ resources once live adapter is enabled.
  }
}
