# Epic 24: Step Functions and Cognito pages

| | |
|---|---|
| **Status** | M0–M4 built (2026-12-08) |
| **Goal** | A developer or learner can see their state machines, run one and follow each step, and find out why an execution failed (a state's error, its retries and catch, the role's permission) or what it waits for (a task token they can answer). They can see their user pools and identity pools, sign a user in and read the tokens, get AWS credentials for that user, and find out why sign-in or credentials were refused |
| **Depends on** | Epic 14 (Lambda: task functions and triggers, and their permissions), Epic 3 (IAM: the roles of state machines and identity pools), Epic 21 (CloudWatch: express execution logs and function logs), Epic 23 (API Gateway: JWT authorizers that trust a user pool), Epics 2, 5 and 19 (DynamoDB, SQS, SNS: direct service integrations), Epic 12 (navigation), Epic 18 (unit 10 of the course) |
| **Background** | The probe below, [docs/aws-emulator/stepfunctions.md](../../docs/aws-emulator/stepfunctions.md) and [docs/aws-emulator/cognito.md](../../docs/aws-emulator/cognito.md) |

## Why
Unit 10's lesson `step-functions-cognito.md` has **no Try it**, and neither service has a page. Epic 23 left Cognito for "a later epic", and its JWT authorizers need a user pool to be useful. The exam asks about both: Standard against Express, retries and catch, waiting for a callback with a task token; user pools against identity pools, and which one gives AWS credentials.

Today's probe shows both are **faithful in the emulator**, so they pass the rule from epic 12 (build a service only if its important features work):
- **Step Functions runs workflows for real**:
  - Pass, Choice, Wait, Parallel, Map, Succeed and Fail work, and Lambda tasks call the real function.
  - Retry and Catch work, and the execution history has AWS's event types.
  - Express workflows run synchronously.
  - Direct DynamoDB, SQS and SNS integrations write for real.
  - A task token pauses an execution until `SendTaskSuccess`.
  - Stop, redrive, versions, aliases, TestState and validation work.
  - The **state machine's role is enforced**: without `lambda:InvokeFunction` the task fails with AWS's AccessDenied message.
- **Cognito user pools behave as on AWS**:
  - Password policy, sign-up, the unconfirmed, disabled and temporary password states, and AWS's error texts.
  - Groups and custom attributes in real RS256 tokens that verify against the pool's JWKS.
  - Refresh, and revocation by global sign-out.
  - Lambda triggers, which need their Lambda permission, as on AWS.
  - The OAuth client credentials flow with resource server scopes.
- **Identity pools give real credentials**: they assume the pool's role, and IAM is enforced with them (S3, DynamoDB).

"Why did my execution fail?" and "why can't this user sign in?" each have several answers that the CLI shows only as raw events or error codes. Pages that follow the steps and name the cause are what the CLI can't give.

The probe also found where the emulator differs from AWS, and the pages must say so:
- **Confirmation codes aren't delivered anywhere** (no email or SMS); a made-up code is refused. Confirm users as an administrator, or with a pre sign-up trigger.
- **No hosted UI or managed login**: `/login` and `/oauth2/authorize` answer 404. The token endpoint works at `https://127.0.0.1:<port>/<domain>/oauth2/token`.
- **`${cognito-identity.amazonaws.com:sub}` isn't replaced in IAM policies**, so the classic "each user's own S3 folder" policy denies every call here. `${aws:userid}` and literal paths work.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: The docs** | **Yes, first** | `stepfunctions.md` and `cognito.md` with the facts below, the differences from AWS, and the practical rules |
| **M1: See** | **Yes** | **State machines** (name, type, created, logging) and a state machine's page: its states as a list in run order (type, next, resource, retry and catch), the definition, the role and whether it allows each task's action, executions (Standard), versions and aliases, logging, tags. **An execution's page**: status, input and output, and a **timeline** from the history: each state with its input, output, duration, attempts, and the error and cause. **User pools** and a pool's page: sign-in settings and password policy, app clients (auth flows, secret, OAuth scopes), users (status, enabled, groups), groups, triggers with whether each function lets Cognito call it, domain, resource servers, and the endpoints on the emulator (issuer, JWKS, token). **Identity pools**: providers, roles, and whether each role's trust policy names this pool |
| **M2: Run, sign in, and explain** | **Yes** | **Start an execution** with an input and follow it (Express: run it synchronously and show the result and its log lines). **Why it failed**: the state that failed, its error and cause, which Retry matched and how many attempts ran, which Catch took it. Named causes: a missing role permission (with the action and a link to the role), a `States.Runtime` path error, the function's own error (with its log). **Waiting for a callback**: the waiting state with its token, and buttons to send success or failure. Stop, redrive, TestState on one state. **Sign in as a user** (username and password): the decoded tokens (claims, groups, expiry, a copy button for API Gateway's request panel), the `NEW_PASSWORD_REQUIRED` challenge answered on the page, or the refusal named: wrong password, not confirmed, disabled, the password policy, a trigger without permission. **Get AWS credentials** from an identity pool with that user's ID token: the role assumed and the expiry, or why not (provider not set, no role, guests not allowed, trust policy) |
| **M3: Change state** | **Yes** | **Step Functions:** create and update a state machine from JSON (checked with `ValidateStateMachineDefinition`, diagnostics shown), its type, role and logging; delete. **Cognito:** create a pool (sign in with email or username, password policy, auto-verified email); app clients (auth flows, secret, client credentials scopes); users (create with a temporary password, confirm, set a password, enable, disable, delete); groups and membership; triggers with **"Allow Cognito to call it"**; a domain and resource servers. **Identity pools:** create one with a pool's client, set its roles |
| **M4: The course** | **Yes** | Try its in `step-functions-cognito.md`, described below |
| Workflow Studio (drag-and-drop editing) | **No** | JSON with validation is enough here; the list of states shows the flow |
| A drawn diagram of the states | **Maybe, later** | The list in run order carries the same facts |
| Distributed Map, `.sync` jobs, activities | **No** | Not measured; minor on the exam |
| Hosted UI, managed login, MFA, federation (SAML, OIDC, social) | **No** | Not served (hosted UI) or not measured. The lesson covers them |

**M4's Try its:**
1. A state machine that calls the Lambda lesson's `course-hello`:
   - It fails first: its role can't call the function. The page names the missing action.
   - Allow it on the IAM page, then run it again: it succeeds.
   - Then a step that waits with a task token, through an SQS message, until you press **Send success** on the execution's page.
2. A user pool with an app client:
   - A user signed up with the CLI can't sign in (not confirmed). Confirm them on the page and sign in.
   - Read the ID token's groups.
   - Then an identity pool turns that token into credentials for a role that may list buckets but not create them.

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-08)
| Fact | Design impact |
|---|---|
| A Standard workflow with Pass, Choice, Wait (1 s), a Lambda task (`arn:aws:states:::lambda:invoke` with `ResultSelector`), Parallel and inline Map **succeeded** with the right output in 1.5 s; its history had 39 events with AWS's types (`TaskScheduled`, `MapIterationStarted`, …) | M1's timeline is built from `GetExecutionHistory` |
| **The role is enforced**: without `lambda:InvokeFunction` the task failed with `Lambda.AWSLambdaException` "User: arn:aws:sts::…:assumed-role/p24-sfn/… is not authorized to perform: lambda:InvokeFunction on resource: … because no identity-based policy allows the lambda:InvokeFunction action" | M2 names the missing action and links to the role; the Try it starts there |
| A function that raises: `TaskFailed` with error `ValueError` and the function's error JSON as the cause; `Retry` with `MaxAttempts: 2` made **3 attempts**, then `Catch` went to a Fail state with its own error and cause | M2 counts attempts and names the Retry and Catch that applied |
| A Choice on a missing field: `States.Runtime` "An error occurred while executing the state 'Check' (entered at the event id #4). Invalid path '$.fail': The choice state's condition path references an invalid value." (as on AWS) | M2 explains it and suggests `IsPresent` |
| **Express**: `StartSyncExecution` returns the status, output and billing details (64 MB, 100 ms); `ListExecutions` on it is refused (`StateMachineTypeNotSupported`, as on AWS); executions are seen only in its log | M2 runs Express synchronously and shows its log lines |
| Direct integrations: `dynamodb:putItem`, `sqs:sendMessage` and `sns:publish` wrote for real. The output carries AWS's `SdkHttpMetadata` | M1 shows a task's resource and the action the role needs |
| **Task token**: `sqs:sendMessage.waitForTaskToken` sent `$$.Task.Token`; the execution stayed RUNNING until `SendTaskSuccess`, then SUCCEEDED with the given output | M2's **Send success / Send failure**; the token comes from the history |
| Logging: `UpdateStateMachine` with a log group is refused until the role may write logs ("The state machine IAM Role is not authorized to access the Log Destination"); then every Express run writes AWS's JSON events | M3 says what the role needs |
| `StopExecution` → ABORTED with the given error; `RedriveExecution` works (`redriveCount` 1); versions, aliases and starting through an alias work; `TestState` ran a Pass state; `ValidateStateMachineDefinition` returned "Missing 'Next' target: Nope" | M2 has Stop, Redrive and TestState; M3 validates before saving |
| Tags work, and **the tagging API finds state machines** | Resources by tag shows them with no extra reads |
| **User pools**: password policy enforced ("Password did not conform with policy: Password not long enough"); sign-up gives `UserConfirmed: false` and delivery details; sign-in when unconfirmed "User is not confirmed."; wrong password "Incorrect username or password."; disabled "User is disabled." | M2 names each refusal |
| **Confirmation codes aren't delivered** (nothing in the emulator's log); a made-up code gives `CodeMismatchException`. `AdminConfirmSignUp` works; `email_verified` stays false after it (as on AWS) | M3's **Confirm**; the doc and the page say so |
| `AdminCreateUser` with a temporary password → `FORCE_CHANGE_PASSWORD`; sign-in returns `NEW_PASSWORD_REQUIRED` and a session; `RespondToAuthChallenge` returns tokens | M2 answers the challenge on the page |
| Tokens: RS256 with a `kid`; `iss` `https://127.0.0.1:<port>/<pool-id>`; ID token with `cognito:groups`, `custom:team`, `email`; access token with `client_id` and `scope`; 3,600 s. **They verify against `/<pool-id>/.well-known/jwks.json`**, and a forged signature is refused (PyJWT). The OpenID discovery document works | M2 decodes and shows the claims; the copy goes to API Gateway's panel |
| `REFRESH_TOKEN_AUTH` works; `GlobalSignOut` revokes: "Access Token has been revoked", "Refresh Token has been revoked" | Not on the page (an M2 detail at most) |
| **Triggers**: without the function's permission for `cognito-idp.amazonaws.com`, sign-up fails with `UnexpectedLambdaException` "PreSignUp invocation failed due to error AccessDeniedException." With it, a pre sign-up trigger auto-confirmed and verified the user, and a pre token generation trigger added a claim | M1 shows whether each trigger may be called; M3's "Allow Cognito to call it" |
| **`UpdateUserPool` resets the settings it isn't given** (adding triggers reset the password policy to the default, as on AWS) | M3 sends the whole configuration on every update |
| Client credentials: `POST /<domain>/oauth2/token` with the client's secret gave an access token with the resource server's scope; a scope the client lacks gives `invalid_scope`, a bad secret `invalid_client`. **`/login` and `/oauth2/authorize` answer 404** (no hosted UI) | M1 shows the token endpoint on the emulator; no hosted UI link |
| **Identity pools**: `GetId` and `GetCredentialsForIdentity` with a user pool ID token gave credentials for the pool's authenticated role (`assumed-role/p24-auth/CognitoIdentityCredentials`); without a login: "Unauthenticated access is not supported for this identity pool." With those credentials, S3 and DynamoDB calls outside the role's policy are denied with AWS's messages (`sqs:ListQueues` isn't checked, as [iam.md](../../docs/aws-emulator/iam.md) says) | M2's **Get AWS credentials**, and its refusals |
| **`${cognito-identity.amazonaws.com:sub}` isn't replaced** in a policy: the user's own folder was denied; the same path written literally, or with `${aws:userid}`, was allowed | M2 says so when the role's policy uses the variable; the Try it doesn't rely on it |
| Not measured: Terraform for both services, EventBridge or API Gateway starting an execution, Distributed Map, `.sync`, activities, MFA, federation | Measure in M0 what M3 or M4 needs (Terraform `aws_sfn_state_machine` and `aws_cognito_user_pool` at least) |

## Scope
- **M0:** the two docs, with the facts above, plus Terraform for both services (measured in M0).
- **M1:**
  - Step Functions: state machines; a state machine's page; an execution's page with its timeline.
  - Cognito: user pools; a pool's page; identity pools and their roles.
  - Navigation, home counts, *Resources by tag* links.
- **M2:**
  - Step Functions: start (Standard, or Express synchronously), follow, explain a failure, answer a task token, stop, redrive, TestState.
  - Cognito: sign in as a user (with the new password challenge) and explain refusals; get AWS credentials from an identity pool and explain refusals.
- **M3:**
  - Step Functions: create, update and delete state machines from JSON, with validation.
  - Cognito: pools, clients, users and their actions, groups, triggers with their permission, domain, resource servers; identity pools and their roles.
- **M4:** the two Try its above, run on the emulator with the lesson's own steps.

## User stories
- **SF-1:** See every state machine with its states, role and executions, and follow an execution step by step.
- **SF-2:** Start an execution and find out why it failed or what it waits for; answer a task token.
- **SF-3 (M3):** Create and change a state machine from JSON, checked before it's saved.
- **CG-1:** See every user pool with its clients, users, groups and triggers, and every identity pool with its roles.
- **CG-2:** Sign a user in and read their tokens; get AWS credentials for them; find out why either is refused.
- **CG-3 (M3):** Create a pool, a client and users, confirm them, put them in groups, add triggers, and connect an identity pool.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/stepfunctions/state-machines` | `ListStateMachines` |
| GET | `/stepfunctions/state-machines/detail?arn=` | `DescribeStateMachine`, `ListExecutions` (Standard), `ListStateMachineVersions`, `ListStateMachineAliases`, `ListTagsForResource`; the role's policies (IAM) for each task's action |
| GET | `/stepfunctions/executions/detail?arn=` | `DescribeExecution`, `GetExecutionHistory`; the explanation; the failed function's log (`FilterLogEvents`) |
| POST | `/stepfunctions/executions` (`{ arn, input, name? }`) | `StartExecution`, or `StartSyncExecution` for Express (then its log lines) |
| POST | `/stepfunctions/executions/stop`, `/stepfunctions/executions/redrive` | `StopExecution`, `RedriveExecution` |
| POST | `/stepfunctions/task-token` (`{ token, outcome, output \| error, cause }`) | `SendTaskSuccess`, `SendTaskFailure` |
| POST | `/stepfunctions/test-state` | `TestState` |
| PUT, DELETE | `/stepfunctions/state-machines` (M3) | `ValidateStateMachineDefinition`, `CreateStateMachine`, `UpdateStateMachine`, `DeleteStateMachine` |
| GET | `/cognito/user-pools` | `ListUserPools` |
| GET | `/cognito/user-pools/detail?id=` | `DescribeUserPool`, `ListUserPoolClients`, `DescribeUserPoolClient`, `ListGroups`, `ListResourceServers`, `DescribeUserPoolDomain`; `GetPolicy` (Lambda) for each trigger |
| GET | `/cognito/users?poolId=&filter=` | `ListUsers`, `AdminListGroupsForUser` |
| POST | `/cognito/sign-in` (`{ poolId, clientId, username, password, newPassword? }`) | `InitiateAuth` (or `AdminInitiateAuth` when the client lacks `USER_PASSWORD_AUTH`), `RespondToAuthChallenge`; the decoded tokens and the explanation |
| GET | `/cognito/identity-pools`, `/cognito/identity-pools/detail?id=` | `ListIdentityPools`, `DescribeIdentityPool`, `GetIdentityPoolRoles`; `GetRole` (IAM) for the trust policy |
| POST | `/cognito/credentials` (`{ identityPoolId, idToken }`) | `GetId`, `GetCredentialsForIdentity`, then `GetCallerIdentity` with them. Returns the role, the access key ID and the expiry, **never the secret key** |
| PUT, DELETE | `/cognito/user-pools`, `/cognito/clients`, `/cognito/users`, `/cognito/groups`, `/cognito/domain`, `/cognito/resource-servers`, `/cognito/identity-pools` (M3) | The matching create, update and delete operations. `UpdateUserPool` and `UpdateUserPoolClient` send the whole configuration |
| POST | `/cognito/users/action` (`{ poolId, username, action }`: confirm, enable, disable, set password, add to or remove from a group; M3) | `AdminConfirmSignUp`, `AdminEnableUser`, `AdminDisableUser`, `AdminSetUserPassword`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup` |
| POST | `/cognito/trigger-permission` (`{ poolId, functionName }`, M3) | `AddPermission` (Lambda) for `cognito-idp.amazonaws.com` with the pool's ARN |

Sign-in and credentials failures are **answers, not errors**: 200 with `{ result: "refused", checks, verdict }`, like epic 23's request panel. Passwords and tokens go to the console's server only to be forwarded, and are never stored or logged.

New error codes:
- 404: `STATE_MACHINE_NOT_FOUND`, `EXECUTION_NOT_FOUND`, `POOL_NOT_FOUND`, `CLIENT_NOT_FOUND`, `USER_NOT_FOUND`, `GROUP_NOT_FOUND`, `IDENTITY_POOL_NOT_FOUND`.
- 409: `STATE_MACHINE_EXISTS`, `USER_EXISTS`, `GROUP_EXISTS`, `EXECUTION_NOT_RUNNING` (stop, send a token).
- 400: `INVALID_DEFINITION` (with the validator's diagnostics in `details`), `TASK_TOKEN_INVALID`, `PASSWORD_POLICY`. Other refusals come as 400 `AWS_VALIDATION_ERROR` with AWS's message.

**SDKs:**
- Next.js: `@aws-sdk/client-sfn`, `@aws-sdk/client-cognito-identity-provider`, `@aws-sdk/client-cognito-identity`.
- Rust: `aws-sdk-sfn`, `aws-sdk-cognitoidentityprovider`, `aws-sdk-cognitoidentity`. These are three new SDK crates, and the identity provider one is large. Build once with `-j 1`, with the test servers stopped, and add them to the `opt-level = 0` profile list.
- The token endpoint call (M1 shows it; M2 doesn't need it) and JWT decoding need no SDK.

## Build plan
1. M0 docs, with Terraform measured for both services on the test emulator.
2. M1 and M2 for Step Functions, then for Cognito:
   - The Next.js server and routes come first, then pages under two new services: "Step Functions" (Application integration) and "Cognito" (Security and identity).
   - Then the Rust API (a background agent, as for epics 19 to 23) and parity steps.
   - Parity compares configurations, explanations and decoded claims, not times, token strings or IDs.
3. M3, then M4's Try it steps. Each is run on the emulator with the lesson's own steps.
4. Prove the explanations by breaking them, one at a time:
   - a role without `lambda:InvokeFunction`;
   - a function that raises, with Retry and Catch;
   - a Choice on a missing field;
   - a task token that's answered, and one that times out;
   - an unconfirmed user, a disabled user, a wrong password, a weak new password;
   - a trigger without permission;
   - an identity pool without the user pool as a provider;
   - a role whose trust policy names another pool;
   - a policy with `${cognito-identity.amazonaws.com:sub}`.
5. Browser tests, design checks, docs and navigation (epic 12's steps). Test on a separate emulator: every function that was called keeps memory in it (lambda.md).

## What was built (2026-12-08)
- **M0:** `docs/aws-emulator/stepfunctions.md` and `docs/aws-emulator/cognito.md`, with Terraform measured for both services (`aws_sfn_state_machine`, Standard and Express with logging; the user pool, client, group, domain, identity pool and its roles: all re-plan with no changes). Found during the build:
  - a `.waitForTaskToken` task with `TimeoutSeconds` and no callback fails the execution with `States.Timeout`, and its token is refused afterwards (`TaskTimedOut`);
  - `InitiateAuth` with `SECRET_HASH` works for a client with a secret, and its two refusals name the cause;
  - a trigger that doesn't return the event: "Unrecognizable lambda output";
  - **an identity pool's role trust policy is enforced** (the federated principal and `aud`), with one message for that and for a missing role;
  - **an identity pool provider's app client isn't checked**: a token from another client of the same pool gets credentials (AWS: "Incorrect token audience"); the credentials panel says so;
  - **the tagging API returns no Cognito resources**, so *Resources by tag* reads user pools and identity pools from Cognito.
- **M1–M3:**
  - Step Functions pages: `/stepfunctions` (create from JSON, with the validator's diagnostics); `/stepfunctions/machine?arn=` (start, executions, states, what the role may do, test a state, definition, versions and aliases, edit, delete); `/stepfunctions/execution?arn=` (why it ended this way, answer a task token, the states it went through, input and output, stop, redrive).
  - Cognito pages: `/cognito` and `/cognito/pool?id=` (sign in as a user, users and their actions, app clients, groups, Lambda triggers with "Allow Cognito to call it", domain and resource servers, details); `/cognito/identity-pools` and `/cognito/identity-pool?id=` (get AWS credentials as a user, providers, roles with their trust checks, the trust policy a role needs).
  - Explanations are written by the API: an execution's verdict from its history (the role's missing action, a function's error with its retries and catch, a Choice on a missing field, a callback that timed out or failed); a sign-in's checks (client flows, secret, password, signature against the JWKS, groups, issuer) or the refusal's cause; the credentials' checks (token, provider, trust, the `sub` variable) or the refusal's cause.
  - Every case in step 4 of the build plan gave its result and named its cause, through the pages or the API.
  - Navigation (Step Functions under Application integration; Cognito after IAM, with User pools and Identity pools), home counts, *Resources by tag* links to the three kinds of page. The role, function and log group pickers read again when a dialog opens, so a role made with the CLI a moment ago is there.
- Not built: SignUp and confirmation codes (the emulator delivers none: users are created and confirmed as an administrator), MFA, federation, the hosted UI (the emulator serves none), refresh and sign-out on the page, editing aliases, a visual workflow editor.
- **M4:** two Try its in unit 10's `step-functions-cognito.md`:
  - a workflow that calls `course-hello` and waits for a callback through an SQS queue: it fails because the role can't call the function; add the permission, Redrive, send success; a second run answered with failure ends with that error;
  - a user pool with a temporary password (a short new password is refused, one that fits signs in, a disabled user is refused), then an identity pool whose role trusts it gives credentials, and removing the provider gets a refusal.

  Both were run on the emulator with the lesson's own steps.
- **Rust:** crates `backend/crates/stepfunctions` and `backend/crates/cognito`, parity steps in `scripts/api-parity.py` (`epic24`).

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: The docs | – | `stepfunctions.md` and `cognito.md` hold the facts above and Terraform |
| M1: See | SF-1, CG-1 | State machines, executions, pools and identity pools made by Terraform or the CLI show with their states, timelines, clients, users, triggers and roles |
| M2: Run, sign in, explain | SF-2, CG-2 | Each case in step 4 of the build plan gives its result and names its cause |
| M3: Change state | SF-3, CG-3 | A state machine can be created and changed from JSON; a pool, a client, users, groups, a trigger and an identity pool can be set up from the console |
| M4: The course | – | Unit 10's `step-functions-cognito.md` has the two Try its, run on the emulator |
