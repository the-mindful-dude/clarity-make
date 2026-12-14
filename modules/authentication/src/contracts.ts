import { createPortToken } from "@repo/core/client";
import type {
  AuthenticationAdapterInput,
  AuthenticationAdapterPort
} from "@repo/core/client";

export type AuthenticationInput = AuthenticationAdapterInput;
export type AuthenticationPort = AuthenticationAdapterPort;

export const authenticationPort = createPortToken<AuthenticationPort>("authentication.service");
