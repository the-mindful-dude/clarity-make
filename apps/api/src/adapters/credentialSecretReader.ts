import {createEnvironmentCredentialSecretReader} from "./credential-secret-reader.js";

/** One process-owned reader; close after request handling and executions drain. */
export const credentialSecretReader = createEnvironmentCredentialSecretReader({
  keyringJson: process.env.SECRET_ENCRYPTION_KEYRING_JSON,
  legacyKeyHex: process.env.ENCRYPTION_KEY
});
