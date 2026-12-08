# Amazon Cognito in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-08) in Docker on macOS, with the AWS CLI v2, curl, PyJWT and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. Cognito, in one minute
Cognito has two parts:

- A **user pool** is a user directory. Users sign up and sign in, and get three **tokens** (JWTs, signed with the pool's RSA keys):
  - the **ID token** says who they are (email, groups, custom attributes);
  - the **access token** says what they may do (scopes), for your API;
  - the **refresh token** gets new ones.

  An **app client** is how an app signs in: which flows it may use (password, refresh, OAuth), and whether it has a secret. **Groups** put users in roles, and the tokens list them in `cognito:groups`. **Lambda triggers** run your code at sign-up, before tokens are issued, and so on. A **domain** gives the pool OAuth endpoints, and a **resource server** defines custom scopes for machine-to-machine tokens (client credentials).
- An **identity pool** turns a sign-in (a user pool token, or Google, or a guest) into **temporary AWS credentials** for an IAM role. Its role's trust policy must name the identity pool.

## 2. How the API works
JSON over HTTP, under two service names: `cognito-idp` for user pools (`X-Amz-Target: AWSCognitoIdentityProviderService.<Operation>`) and `cognito-identity` for identity pools. Terraform endpoints: `cognitoidp`, `cognitoidentity`.

| Group | Operations |
|---|---|
| User pools | `CreateUserPool`, `ListUserPools`, `DescribeUserPool`, `UpdateUserPool` (**resets every setting it isn't given**), `DeleteUserPool` |
| App clients | `CreateUserPoolClient`, `ListUserPoolClients`, `DescribeUserPoolClient`, `UpdateUserPoolClient`, `DeleteUserPoolClient` |
| Users (admin) | `AdminCreateUser`, `ListUsers` (with a filter), `AdminGetUser`, `AdminConfirmSignUp`, `AdminSetUserPassword`, `AdminEnableUser`, `AdminDisableUser`, `AdminDeleteUser` |
| Groups | `CreateGroup`, `ListGroups`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup`, `AdminListGroupsForUser`, `ListUsersInGroup` |
| Sign-up and sign-in | `SignUp`, `ConfirmSignUp`, `InitiateAuth` (`USER_PASSWORD_AUTH`, `REFRESH_TOKEN_AUTH`), `AdminInitiateAuth`, `RespondToAuthChallenge`, `GetUser`, `GlobalSignOut` |
| OAuth | `CreateUserPoolDomain`, `CreateResourceServer`; the token endpoint `POST /<domain>/oauth2/token` |
| Identity pools | `CreateIdentityPool`, `ListIdentityPools`, `DescribeIdentityPool`, `SetIdentityPoolRoles`, `GetIdentityPoolRoles`, `GetId`, `GetCredentialsForIdentity` |

## 3. What AWS Emulator gives you
- **Sign-up and sign-in behave as on AWS, and the tokens are real**: they verify against the pool's keys.
- **Identity pools give real credentials**, and IAM limits them.

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_cognito_user_pool` (email as username, password policy), `aws_cognito_user_pool_client`, `aws_cognito_user_group`, `aws_cognito_user_pool_domain`, `aws_cognito_identity_pool` and `aws_cognito_identity_pool_roles_attachment` apply in under a second each and re-plan with **no changes**. The pool's `endpoint` is the AWS form, `cognito-idp.us-east-1.amazonaws.com/<pool-id>` |
| Password policy | Enforced: "Password did not conform with policy: Password not long enough", "… Password must have uppercase characters" |
| Sign-up | `UserConfirmed: false`, with delivery details (`a***@e***`, `EMAIL`) |
| Refusals | Unconfirmed: `UserNotConfirmedException` "User is not confirmed."; wrong password: `NotAuthorizedException` "Incorrect username or password."; disabled: "User is disabled."; a flow the client doesn't allow: `InvalidParameterException` "USER_PASSWORD_AUTH flow not enabled for this client" |
| Other errors | `ResourceNotFoundException` "User pool <id> does not exist.", "User pool client does not exist.", "Group not found."; `UserNotFoundException` "User does not exist."; `UsernameExistsException` "User account already exists"; `GroupExistsException` "A group with the name already exists."; a weak temporary password: `InvalidPasswordException` "Password did not conform with password policy: …" |
| Client secret | `InitiateAuth` with `SECRET_HASH` (HMAC-SHA256 of username + client ID, keyed with the secret) signs in. Without it: `NotAuthorizedException` "Client <id> is configured with secret but SECRET_HASH was not received"; a wrong one: "Unable to verify secret hash for client <id>" |
| **Confirmation codes** | **Not delivered anywhere** (no email, nothing in the emulator's log). A made-up code: `CodeMismatchException` "Invalid verification code provided, please try again." `AdminConfirmSignUp` works; `email_verified` stays false after it (as on AWS) |
| Temporary password | `AdminCreateUser` → `FORCE_CHANGE_PASSWORD`; sign-in returns the `NEW_PASSWORD_REQUIRED` challenge and a session; `RespondToAuthChallenge` with a new password returns the tokens |
| **Tokens** | RS256 with a `kid`, issuer `https://127.0.0.1:<port>/<pool-id>`, 3,600 s. ID token: `sub`, `aud`, `cognito:username`, `email`, `email_verified`, `custom:*`, `cognito:groups`. Access token: `client_id`, `username`, `scope` (`aws.cognito.signin.user.admin`), `cognito:groups`. **They verify against `/<pool-id>/.well-known/jwks.json`** (PyJWT), and a forged signature is refused. `/<pool-id>/.well-known/openid-configuration` works |
| Refresh and sign-out | `REFRESH_TOKEN_AUTH` returns new ID and access tokens. After `GlobalSignOut`: "Access Token has been revoked", "Refresh Token has been revoked" |
| **Triggers** | Without the function's permission for `cognito-idp.amazonaws.com`: `UnexpectedLambdaException` "PreSignUp invocation failed due to error AccessDeniedException." (as on AWS). With it, a pre sign-up trigger auto-confirmed and verified the user, and a pre token generation trigger added a claim. A trigger that doesn't return the event: `InvalidLambdaResponseException` "Unrecognizable lambda output" |
| `UpdateUserPool` | Resets what it isn't given: adding triggers reset the password policy to the default (as on AWS) |
| Groups and filters | Groups appear in both tokens; `ListUsers --filter 'email ^= "ann"'` and `ListUsersInGroup` work |
| **OAuth** | With a domain, a resource server and a client with a secret: `POST https://127.0.0.1:<port>/<domain>/oauth2/token` (client credentials) gives an access token with the resource server's scope; a scope the client lacks: `invalid_scope`; a bad secret: `invalid_client` |
| **Hosted UI** | **Not served**: `/<domain>/login` and `/<domain>/oauth2/authorize` answer 404, though the discovery document lists them |
| **Identity pools** | `GetId` and `GetCredentialsForIdentity` with a user pool ID token give credentials for the authenticated role (`assumed-role/<role>/CognitoIdentityCredentials`). Without a login: "Unauthenticated access is not supported for this identity pool." With the credentials, S3 and DynamoDB calls outside the role's policy are denied with AWS's messages (`sqs:ListQueues` isn't checked: see [iam.md](iam.md)) |
| Identity pool refusals | **The role's trust policy is checked**: one without the `cognito-identity.amazonaws.com` federated principal, or whose `aud` condition names another identity pool, and an identity pool with no authenticated role, all give `InvalidIdentityPoolConfigurationException` "Invalid identity pool configuration. Check assigned IAM roles for this pool." No providers: `NotAuthorizedException` "Identity pool - <id> does not have identity providers configured."; an access token (or anything but an ID token): "Invalid login token. Not a valid OpenId Connect identity token." |
| **Provider's app client** | **Not checked**: `GetId` accepted an ID token issued to an app client the provider doesn't name (AWS: "Incorrect token audience") |
| Tags | `TagResource` and `ListTagsForResource` work on user pools, and identity pool tags on `DescribeIdentityPool`, but **the tagging API (`GetResources`) returns no Cognito resources** ([tagging.md](tagging.md)) |
| **Policy variables** | `${cognito-identity.amazonaws.com:sub}` **isn't replaced**: a policy for the user's own S3 folder denied it. The same path written literally, or with `${aws:userid}`, was allowed |

### Differences from AWS
1. **Confirmation and verification codes aren't delivered.** Confirm users with `AdminConfirmSignUp`, or auto-confirm them with a pre sign-up trigger.
2. **No hosted UI or managed login**: sign in with the API. The token endpoint works at `/<domain>/oauth2/token` on the emulator (on AWS: `https://<domain>.auth.<region>.amazoncognito.com/oauth2/token`).
3. **`${cognito-identity.amazonaws.com:sub}` isn't replaced** in IAM policies, so "each user's own folder" policies deny everything here.
4. **An identity pool provider's app client isn't checked**: a token from any client of the pool gets credentials. Test that on AWS.
5. **Cognito resources aren't in the tagging API**, so tag searches (and Resource Groups) don't find them.
6. The issuer is `https://127.0.0.1:<port>/<pool-id>`, not `https://cognito-idp.<region>.amazonaws.com/<pool-id>`. API Gateway's JWT authorizer accepts the AWS form for it ([apigateway.md](apigateway.md)).

### Known gaps
- Not measured: MFA (SMS, TOTP), federation (SAML, OIDC, social), the authorization code flow, advanced security, user migration triggers, custom authentication challenges, unauthenticated (guest) identities.
- A Lambda trigger that was called keeps memory in the emulator after it is deleted: see [lambda.md](lambda.md).
- Everything is in memory: pools and users disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
POOL=$(aws cognito-idp create-user-pool --pool-name app --username-attributes email --query UserPool.Id --output text)
CLIENT=$(aws cognito-idp create-user-pool-client --user-pool-id $POOL --client-name web \
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH --query UserPoolClient.ClientId --output text)
aws cognito-idp sign-up --client-id $CLIENT --username ann@example.com --password 'Example-pass1' \
  --user-attributes Name=email,Value=ann@example.com
aws cognito-idp admin-confirm-sign-up --user-pool-id $POOL --username ann@example.com   # no code arrives here
aws cognito-idp initiate-auth --client-id $CLIENT --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters USERNAME=ann@example.com,PASSWORD='Example-pass1' --query AuthenticationResult.IdToken
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_cognito_user_pool" "pool" {
  name                     = "tf24-pool"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  password_policy {
    minimum_length    = 10
    require_numbers   = true
    require_symbols   = false
    require_uppercase = false
    require_lowercase = true
  }
}

resource "aws_cognito_user_pool_client" "web" {
  name                = "tf24-web"
  user_pool_id        = aws_cognito_user_pool.pool.id
  explicit_auth_flows = ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]
}

resource "aws_cognito_identity_pool" "ids" {
  identity_pool_name               = "tf24 ids"
  allow_unauthenticated_identities = false
  cognito_identity_providers {
    client_id     = aws_cognito_user_pool_client.web.id
    provider_name = aws_cognito_user_pool.pool.endpoint
  }
}

resource "aws_cognito_identity_pool_roles_attachment" "r" {
  identity_pool_id = aws_cognito_identity_pool.ids.id
  roles            = { authenticated = aws_iam_role.auth.arn } # trusts cognito-identity.amazonaws.com for this pool
}
```
Add `cognitoidp` and `cognitoidentity` (and `iam`, `sts`) to the provider's `endpoints`.

## 5. In the console
- **Cognito** (epic 24): `/cognito` lists user pools with their ID, estimated users and dates; create one (name, sign in with a username or an email, the password policy, "only administrators create users", deletion protection). Nav: User pools, Identity pools.
  - **A user pool's page** (`/cognito/pool?id=`):
    - **Sign in as a user**: an app client, a username and a password. The console's server signs in (`InitiateAuth` with `USER_PASSWORD_AUTH`, adding `SECRET_HASH` for a client with a secret, or `AdminInitiateAuth` when the client only allows the admin flow) and shows a verdict and checks: the client's flows, its secret, the password, the token signature against the pool's JWKS, the user's groups and the issuer. Then the tokens (with copy buttons) and their decoded claims. A temporary password asks for a new one and answers the challenge. A refusal names its cause: not confirmed, disabled, wrong password, no such user, a weak new password, a flow the client doesn't allow, a missing secret hash, or a trigger Cognito may not call or whose output it can't read.
    - **Users**: up to 60, filtered by the start of the username or email, with status (or Disabled), whether the email is verified, groups and creation date. Create one (a temporary or permanent password, with no message sent), confirm, disable or enable, set a password, add to or remove from a group, delete.
    - **App clients**: flows, secret, OAuth flows and scopes, callback URLs, token lifetimes (create, edit, delete). The secret stays on the console's server.
    - **Groups** with description, precedence and role (create, edit, delete).
    - **Lambda triggers**: each trigger's function, and whether its policy lets this pool call it, with an "Allow Cognito to call it" button (`AddPermission` for `cognito-idp.amazonaws.com` with the pool's ARN); set or remove triggers.
    - **Domain and resource servers**: the domain with its token endpoint on the emulator, and resource servers with their scopes (create, delete).
    - Details (issuer, JWKS URL, the AWS issuer API Gateway accepts, the password policy), tags, delete.
  - **Identity pools** (`/cognito/identity-pools`): name, ID, guest access; create one with its user pool providers (a pool and an app client each), its authenticated role and, with guest access, a guest role.
  - **An identity pool's page** (`/cognito/identity-pool?id=`):
    - **Get AWS credentials as a user**: pick a provider's user pool and sign in (as above), then "Get AWS credentials". The console's server runs `GetId` and `GetCredentialsForIdentity`, then `GetCallerIdentity` with them, and shows the identity ID, the assumed role, the access key ID and when it expires (never the secret key), or why there are none. The checks cover the token (an ID token from a provider of this pool, with a note that the emulator doesn't check the app client), the role's trust policy (the federated principal, `aud` naming this pool, `amr` for signed-in users) and whether a role policy uses `${cognito-identity.amazonaws.com:sub}`, which the emulator doesn't replace.
    - User pool providers; the authenticated and guest roles, each with its trust checks; **the trust policy a role needs**, ready to copy; details, tags, edit, delete.
  - Home counts user pools; *Resources by tag* finds user pools and identity pools by reading their tags directly, since the tagging API doesn't return them.
  - **Course:** unit 10's Step Functions and Cognito lesson has a Try it: a user pool with a temporary password (a short new password is refused, then one that fits signs in; disabled, the user is refused), then an identity pool whose role trusts it gives credentials, and removing the provider gets a refusal.

## 6. Practical rules
1. Use the emulator to check sign-up, sign-in, groups, triggers, the claims your API reads, and the credentials an identity pool gives.
2. Confirm test users as an administrator: codes don't arrive.
3. Give each trigger its Lambda permission for `cognito-idp.amazonaws.com`, here as on AWS.
4. Send the whole configuration to `UpdateUserPool`, or the settings you leave out go back to their defaults.
5. Test per-user policies that use `${cognito-identity.amazonaws.com:sub}` on AWS.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [User pools](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools.html), [identity pools](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-identity.html), [Lambda triggers](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-working-with-lambda-triggers.html), [the token endpoint](https://docs.aws.amazon.com/cognito/latest/developerguide/token-endpoint.html)
- Our probe scripts (AWS CLI v2, curl, PyJWT, Terraform), 2026-12-08
