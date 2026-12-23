# Security

## Report a problem

Please report security problems privately, not in a public issue: open the repo's **Security** tab and choose **Report a vulnerability**. Include the steps to reproduce it and what an attacker could do.

Please test on your own copy ([how to run one](cloud/README.md#test-locally)). On the hosted service at clerk.discomp.cloud, use only your own account, and don't run load tests or open other people's data.

## In scope

- The hosted service and its code in `cloud/`
- The fetch node and local server in `src/`
- The job image in `image/`

## Know before you run it

- **`run_code` is not a hard sandbox.** The local server runs agent-written JavaScript in `node:vm`. Use it only with your own agent, on your own machine. In HTTP mode, always set `MCP_AUTH_TOKEN`.
- **Self-hosted runners need a private repo.** On a public repo, a stranger's pull request can run code on the runner machine.
- **Fetch nodes trust the Worker.** `NODE_TOKEN` lets a machine receive jobs and return transcripts. Keep it secret, and change it if a node is lost.
