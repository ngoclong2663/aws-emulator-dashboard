import "server-only";

import {
  AdminAddUserToGroupCommand,
  AdminConfirmSignUpCommand,
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminSetUserPasswordCommand,
  CreateGroupCommand,
  CreateResourceServerCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  CreateUserPoolDomainCommand,
  DeleteGroupCommand,
  DeleteResourceServerCommand,
  DeleteUserPoolClientCommand,
  DeleteUserPoolCommand,
  DeleteUserPoolDomainCommand,
  DescribeResourceServerCommand,
  DescribeUserPoolClientCommand,
  DescribeUserPoolCommand,
  GetGroupCommand,
  UpdateGroupCommand,
  UpdateResourceServerCommand,
  UpdateUserPoolClientCommand,
  UpdateUserPoolCommand,
  type LambdaConfigType,
} from "@aws-sdk/client-cognito-identity-provider";
import { CreateIdentityPoolCommand, DeleteIdentityPoolCommand, DescribeIdentityPoolCommand, GetIdentityPoolRolesCommand, SetIdentityPoolRolesCommand, UpdateIdentityPoolCommand } from "@aws-sdk/client-cognito-identity";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";

import { TRIGGER_NAMES, type TClientBody, type TDomainBody, type TGroupBody, type TIdentityPoolBody, type TResourceServerBody, type TTriggerPermissionBody, type TUserActionBody, type TUserBody, type TUserPoolBody } from "@/features/cognito/schemas/cognito-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { codeOf, cognito, messageOf } from "./shared";

const providerOf = (poolId: string) => `cognito-idp.${poolId.split("_")[0]}.amazonaws.com/${poolId}`;

/** The pool's Lambda config with the console's triggers replaced, and every other setting kept. */
function lambdaConfigOf(existing: LambdaConfigType | undefined, triggers: TUserPoolBody["triggers"]): LambdaConfigType {
  const out: Record<string, unknown> = { ...(existing ?? {}) };
  for (const name of TRIGGER_NAMES) delete out[name];
  if (triggers.some((t) => t.name === "PreTokenGeneration") || existing?.PreTokenGenerationConfig) delete out.PreTokenGenerationConfig;
  for (const t of triggers) out[t.name] = t.functionArn;
  return out as LambdaConfigType;
}

/**
 * Creates a pool, or changes its name, password policy, sign-up and triggers. UpdateUserPool resets
 * every setting it isn't given, so an update sends the whole configuration it read first.
 */
export async function putUserPool(b: TUserPoolBody): Promise<{ id: string }> {
  const { cognito: client } = await getClients();
  const passwordPolicy = {
    MinimumLength: b.minLength,
    RequireUppercase: b.requireUppercase,
    RequireLowercase: b.requireLowercase,
    RequireNumbers: b.requireNumbers,
    RequireSymbols: b.requireSymbols,
    TemporaryPasswordValidityDays: b.temporaryDays,
  };
  if (!b.id) {
    const out = await cognito(() =>
      client.send(
        new CreateUserPoolCommand({
          PoolName: b.name,
          UsernameAttributes: b.usernameAttributes.length ? b.usernameAttributes : undefined,
          AutoVerifiedAttributes: b.usernameAttributes.includes("email") ? ["email"] : undefined,
          Policies: { PasswordPolicy: passwordPolicy },
          LambdaConfig: b.triggers.length ? lambdaConfigOf(undefined, b.triggers) : undefined,
          AdminCreateUserConfig: { AllowAdminCreateUserOnly: b.adminCreateOnly },
          DeletionProtection: b.deletionProtection ? "ACTIVE" : "INACTIVE",
        }),
      ),
    );
    return { id: out.UserPool?.Id ?? "" };
  }
  const id = b.id;
  const { UserPool: p } = await cognito(() => client.send(new DescribeUserPoolCommand({ UserPoolId: id })));
  if (!p) throw new ApiError(404, "POOL_NOT_FOUND", "The user pool does not exist");
  await cognito(() =>
    client.send(
      new UpdateUserPoolCommand({
        UserPoolId: id,
        PoolName: b.name,
        Policies: { ...p.Policies, PasswordPolicy: { ...p.Policies?.PasswordPolicy, ...passwordPolicy } },
        LambdaConfig: lambdaConfigOf(p.LambdaConfig, b.triggers),
        AutoVerifiedAttributes: p.AutoVerifiedAttributes,
        SmsVerificationMessage: p.SmsVerificationMessage,
        EmailVerificationMessage: p.EmailVerificationMessage,
        EmailVerificationSubject: p.EmailVerificationSubject,
        VerificationMessageTemplate: p.VerificationMessageTemplate,
        SmsAuthenticationMessage: p.SmsAuthenticationMessage,
        UserAttributeUpdateSettings: p.UserAttributeUpdateSettings,
        MfaConfiguration: p.MfaConfiguration,
        DeviceConfiguration: p.DeviceConfiguration,
        EmailConfiguration: p.EmailConfiguration,
        SmsConfiguration: p.SmsConfiguration,
        UserPoolTags: p.UserPoolTags,
        AdminCreateUserConfig: { ...p.AdminCreateUserConfig, AllowAdminCreateUserOnly: b.adminCreateOnly },
        UserPoolAddOns: p.UserPoolAddOns,
        AccountRecoverySetting: p.AccountRecoverySetting,
        DeletionProtection: b.deletionProtection ? "ACTIVE" : "INACTIVE",
      }),
    ),
  );
  return { id };
}

export async function deleteUserPool(id: string): Promise<void> {
  const { cognito: client } = await getClients();
  await cognito(() => client.send(new DeleteUserPoolCommand({ UserPoolId: id })));
}

/** Creates an app client, or changes it; an update sends every setting it read first. */
export async function putClient(b: TClientBody): Promise<{ id: string }> {
  const { cognito: client } = await getClients();
  const settings = {
    ClientName: b.name,
    ExplicitAuthFlows: b.flows,
    AllowedOAuthFlows: b.oauthFlows.length ? b.oauthFlows : undefined,
    AllowedOAuthScopes: b.oauthFlows.length ? b.scopes : undefined,
    AllowedOAuthFlowsUserPoolClient: b.oauthFlows.length > 0,
    CallbackURLs: b.callbackUrls.length ? b.callbackUrls : undefined,
    SupportedIdentityProviders: b.oauthFlows.some((f) => f !== "client_credentials") ? ["COGNITO"] : undefined,
    AccessTokenValidity: b.accessMinutes,
    IdTokenValidity: b.idMinutes,
    RefreshTokenValidity: b.refreshDays,
    TokenValidityUnits: { AccessToken: "minutes" as const, IdToken: "minutes" as const, RefreshToken: "days" as const },
  };
  if (!b.id) {
    const out = await cognito(() => client.send(new CreateUserPoolClientCommand({ UserPoolId: b.poolId, GenerateSecret: b.generateSecret, ...settings })));
    return { id: out.UserPoolClient?.ClientId ?? "" };
  }
  const id = b.id;
  const { UserPoolClient: c } = await cognito(() => client.send(new DescribeUserPoolClientCommand({ UserPoolId: b.poolId, ClientId: id })), "CLIENT_NOT_FOUND");
  await cognito(
    () =>
      client.send(
        new UpdateUserPoolClientCommand({
          UserPoolId: b.poolId,
          ClientId: id,
          ...settings,
          ReadAttributes: c?.ReadAttributes,
          WriteAttributes: c?.WriteAttributes,
          LogoutURLs: c?.LogoutURLs,
          DefaultRedirectURI: c?.DefaultRedirectURI && b.callbackUrls.includes(c.DefaultRedirectURI) ? c.DefaultRedirectURI : undefined,
          SupportedIdentityProviders: settings.SupportedIdentityProviders ?? c?.SupportedIdentityProviders,
          AnalyticsConfiguration: c?.AnalyticsConfiguration,
          PreventUserExistenceErrors: c?.PreventUserExistenceErrors,
          EnableTokenRevocation: c?.EnableTokenRevocation,
          EnablePropagateAdditionalUserContextData: c?.EnablePropagateAdditionalUserContextData,
          AuthSessionValidity: c?.AuthSessionValidity,
        }),
      ),
    "CLIENT_NOT_FOUND",
  );
  return { id };
}

export async function deleteClient(poolId: string, id: string): Promise<void> {
  const { cognito: client } = await getClients();
  await cognito(() => client.send(new DeleteUserPoolClientCommand({ UserPoolId: poolId, ClientId: id })), "CLIENT_NOT_FOUND");
}

/** Creates a user with a temporary password (changed at the first sign-in) or a permanent one. Nothing is sent to them. */
export async function putUser(b: TUserBody): Promise<{ username: string }> {
  const { cognito: client } = await getClients();
  const email = b.email || (b.username.includes("@") ? b.username : "");
  const attributes = email ? [{ Name: "email", Value: email }, ...(b.emailVerified ? [{ Name: "email_verified", Value: "true" }] : [])] : [];
  await cognito(() =>
    client.send(
      new AdminCreateUserCommand({
        UserPoolId: b.poolId,
        Username: b.username,
        TemporaryPassword: b.permanent ? undefined : b.password,
        MessageAction: "SUPPRESS",
        UserAttributes: attributes.length ? attributes : undefined,
      }),
    ),
  );
  if (b.permanent) {
    try {
      await cognito(() => client.send(new AdminSetUserPasswordCommand({ UserPoolId: b.poolId, Username: b.username, Password: b.password, Permanent: true })));
    } catch (err) {
      // Don't leave a user without the password asked for.
      await client.send(new AdminDeleteUserCommand({ UserPoolId: b.poolId, Username: b.username })).catch(() => undefined);
      throw err;
    }
  }
  return { username: b.username };
}

export async function deleteUser(poolId: string, username: string): Promise<void> {
  const { cognito: client } = await getClients();
  await cognito(() => client.send(new AdminDeleteUserCommand({ UserPoolId: poolId, Username: username })));
}

export async function userAction(b: TUserActionBody): Promise<void> {
  const { cognito: client } = await getClients();
  const who = { UserPoolId: b.poolId, Username: b.username };
  await cognito(() => {
    switch (b.action) {
      case "confirm":
        return client.send(new AdminConfirmSignUpCommand(who));
      case "enable":
        return client.send(new AdminEnableUserCommand(who));
      case "disable":
        return client.send(new AdminDisableUserCommand(who));
      case "set-password":
        return client.send(new AdminSetUserPasswordCommand({ ...who, Password: b.password, Permanent: b.permanent }));
      case "add-to-group":
        return client.send(new AdminAddUserToGroupCommand({ ...who, GroupName: b.group }));
      case "remove-from-group":
        return client.send(new AdminRemoveUserFromGroupCommand({ ...who, GroupName: b.group }));
    }
  });
}

export async function putGroup(b: TGroupBody): Promise<{ name: string }> {
  const { cognito: client } = await getClients();
  const exists = await client
    .send(new GetGroupCommand({ UserPoolId: b.poolId, GroupName: b.name }))
    .then(() => true)
    .catch((e) => {
      if (codeOf(e) === "ResourceNotFoundException" && /^Group/.test(messageOf(e))) return false;
      return cognito(() => Promise.reject(e));
    });
  const fields = { UserPoolId: b.poolId, GroupName: b.name, Description: b.description || undefined, Precedence: b.precedence ?? undefined, RoleArn: b.roleArn ?? undefined };
  await cognito(() => client.send(exists ? new UpdateGroupCommand(fields) : new CreateGroupCommand(fields)), "GROUP_NOT_FOUND");
  return { name: b.name };
}

export async function deleteGroup(poolId: string, name: string): Promise<void> {
  const { cognito: client } = await getClients();
  await cognito(() => client.send(new DeleteGroupCommand({ UserPoolId: poolId, GroupName: name })), "GROUP_NOT_FOUND");
}

export async function putDomain(b: TDomainBody): Promise<{ domain: string; tokenUrl: string }> {
  const { cognito: client, config } = await getClients();
  await cognito(() => client.send(new CreateUserPoolDomainCommand({ UserPoolId: b.poolId, Domain: b.domain })));
  return { domain: b.domain, tokenUrl: `${config.endpoint}/${b.domain}/oauth2/token` };
}

export async function deleteDomain(poolId: string, domain: string): Promise<void> {
  const { cognito: client } = await getClients();
  await cognito(() => client.send(new DeleteUserPoolDomainCommand({ UserPoolId: poolId, Domain: domain })));
}

export async function putResourceServer(b: TResourceServerBody): Promise<{ identifier: string }> {
  const { cognito: client } = await getClients();
  const exists = await client
    .send(new DescribeResourceServerCommand({ UserPoolId: b.poolId, Identifier: b.identifier }))
    .then(() => true)
    .catch((e) => {
      if (codeOf(e) === "ResourceNotFoundException" && !/^User pool /.test(messageOf(e))) return false;
      return cognito(() => Promise.reject(e));
    });
  const fields = { UserPoolId: b.poolId, Identifier: b.identifier, Name: b.name, Scopes: b.scopes.map((s) => ({ ScopeName: s.name, ScopeDescription: s.description })) };
  await cognito(() => client.send(exists ? new UpdateResourceServerCommand(fields) : new CreateResourceServerCommand(fields)));
  return { identifier: b.identifier };
}

export async function deleteResourceServer(poolId: string, identifier: string): Promise<void> {
  const { cognito: client } = await getClients();
  await cognito(() => client.send(new DeleteResourceServerCommand({ UserPoolId: poolId, Identifier: identifier })));
}

/** Creates or changes an identity pool and its roles; an update keeps the settings the console doesn't show. */
export async function putIdentityPool(b: TIdentityPoolBody): Promise<{ id: string }> {
  const { identity } = await getClients();
  const providers = b.providers.map((p) => ({ ProviderName: providerOf(p.poolId), ClientId: p.clientId, ServerSideTokenCheck: false }));
  let id = b.id;
  if (!id) {
    const out = await cognito(
      () => identity.send(new CreateIdentityPoolCommand({ IdentityPoolName: b.name, AllowUnauthenticatedIdentities: b.allowUnauthenticated, AllowClassicFlow: false, CognitoIdentityProviders: providers.length ? providers : undefined })),
      "IDENTITY_POOL_NOT_FOUND",
    );
    id = out.IdentityPoolId ?? "";
  } else {
    const poolId = id;
    const p = await cognito(() => identity.send(new DescribeIdentityPoolCommand({ IdentityPoolId: poolId })), "IDENTITY_POOL_NOT_FOUND");
    await cognito(
      () =>
        identity.send(
          new UpdateIdentityPoolCommand({
            IdentityPoolId: poolId,
            IdentityPoolName: b.name,
            AllowUnauthenticatedIdentities: b.allowUnauthenticated,
            AllowClassicFlow: p.AllowClassicFlow,
            CognitoIdentityProviders: providers,
            SupportedLoginProviders: p.SupportedLoginProviders,
            DeveloperProviderName: p.DeveloperProviderName,
            OpenIdConnectProviderARNs: p.OpenIdConnectProviderARNs,
            SamlProviderARNs: p.SamlProviderARNs,
            IdentityPoolTags: p.IdentityPoolTags,
          }),
        ),
      "IDENTITY_POOL_NOT_FOUND",
    );
  }
  const poolId = id;
  const current = await cognito(() => identity.send(new GetIdentityPoolRolesCommand({ IdentityPoolId: poolId })), "IDENTITY_POOL_NOT_FOUND");
  const roles: Record<string, string> = {};
  if (b.authenticatedRoleArn) roles.authenticated = b.authenticatedRoleArn;
  if (b.unauthenticatedRoleArn) roles.unauthenticated = b.unauthenticatedRoleArn;
  await cognito(() => identity.send(new SetIdentityPoolRolesCommand({ IdentityPoolId: poolId, Roles: roles, RoleMappings: current.RoleMappings })), "IDENTITY_POOL_NOT_FOUND");
  return { id: poolId };
}

export async function deleteIdentityPool(id: string): Promise<void> {
  const { identity } = await getClients();
  await cognito(() => identity.send(new DeleteIdentityPoolCommand({ IdentityPoolId: id })), "IDENTITY_POOL_NOT_FOUND");
}

/** Lets Cognito call a trigger function for this pool: a resource policy statement for cognito-idp.amazonaws.com. */
export async function allowTrigger(b: TTriggerPermissionBody): Promise<{ statementId: string; sourceArn: string }> {
  const { cognito: client, lambda } = await getClients();
  const { UserPool: p } = await cognito(() => client.send(new DescribeUserPoolCommand({ UserPoolId: b.poolId })));
  const sourceArn = p?.Arn ?? "";
  const statementId = `cognito-${b.poolId.replace(/[^\w-]/g, "-")}`;
  try {
    await lambda.send(new AddPermissionCommand({ FunctionName: b.functionName, StatementId: statementId, Action: "lambda:InvokeFunction", Principal: "cognito-idp.amazonaws.com", SourceArn: sourceArn }));
  } catch (err) {
    // Already there: the same statement, so nothing to do.
    if (codeOf(err) === "ResourceConflictException") return { statementId, sourceArn };
    if (codeOf(err) === "ResourceNotFoundException") throw new ApiError(404, "FUNCTION_NOT_FOUND", "The function does not exist");
    throw new ApiError(400, "AWS_VALIDATION_ERROR", messageOf(err) || "Lambda refused the permission");
  }
  return { statementId, sourceArn };
}
