import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";

const SECRET_PARAMS = ["SESSION_SECRET", "GOOGLE_CLIENT_SECRET", "ORIGIN_VERIFY_SECRET"] as const;

/**
 * Secrets stay out of the Lambda environment: `<NAME>_PARAM` names an SSM
 * SecureString that is read once at startup and exposed as `<NAME>`.
 */
export async function withSsmSecrets(env: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  const names = new Map<string, (typeof SECRET_PARAMS)[number]>();
  for (const key of SECRET_PARAMS) {
    const parameter = env[`${key}_PARAM`];
    if (parameter) names.set(parameter, key);
  }
  if (names.size === 0) return env;

  const client = new SSMClient({ region: env.SSM_REGION });
  const { Parameters = [], InvalidParameters = [] } = await client.send(
    new GetParametersCommand({ Names: [...names.keys()], WithDecryption: true }),
  );
  if (InvalidParameters.length > 0) throw new Error(`Missing SSM parameters: ${InvalidParameters.join(", ")}`);

  const resolved = { ...env };
  for (const { Name, Value } of Parameters) resolved[names.get(Name!)!] = Value;
  return resolved;
}
