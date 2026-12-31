# @tetherto/wdk-wallet-evm-erc-4337

[![npm version](https://img.shields.io/npm/v/%40tetherto%2Fwdk-wallet-evm-erc-4337?style=flat-square)](https://www.npmjs.com/package/@tetherto/wdk-wallet-evm-erc-4337)
[![npm downloads](https://img.shields.io/npm/dw/%40tetherto%2Fwdk-wallet-evm-erc-4337?style=flat-square)](https://www.npmjs.com/package/@tetherto/wdk-wallet-evm-erc-4337)
[![license](https://img.shields.io/npm/l/%40tetherto%2Fwdk-wallet-evm-erc-4337?style=flat-square)](https://github.com/tetherto/wdk-wallet-evm-erc-4337/blob/main/LICENSE)
[![docs](https://img.shields.io/badge/docs-docs.wdk.tether.io-0A66C2?style=flat-square)](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337)

**Note**: This package is currently in beta. Please test thoroughly in development environments before using in production.

An ERC-4337 wallet module for EVM-compatible blockchains in WDK (Wallet Development Kit) by Tether. This package provides a clean API for creating, managing, and interacting with account abstraction wallets using BIP-39 seed phrases and EVM-specific derivation paths.

## About WDK

This module is part of the [**WDK (Wallet Development Kit)**](https://docs.wdk.tether.io/) project, which empowers developers to build secure, non-custodial wallets with unified blockchain access, stateless architecture, and complete user control.

For detailed documentation about the complete WDK ecosystem, visit [docs.wdk.tether.io](https://docs.wdk.tether.io).

## Installation

```bash
npm install @tetherto/wdk-wallet-evm-erc-4337
```

## Quick Start

```javascript
import WalletManagerEvmErc4337 from '@tetherto/wdk-wallet-evm-erc-4337'

const seedPhrase = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'

const wallet = new WalletManagerEvmErc4337(seedPhrase, {
  chainId: 11155111, // Sepolia
  provider: 'https://sepolia.drpc.org',
  bundlerUrl: 'https://api.pimlico.io/v2/sepolia/rpc?apikey=YOUR_KEY',
  safeModulesVersion: '0.3.0',
  useNativeCoins: true,
})

const account = await wallet.getAccount(0)
const address = await account.getAddress()
console.log('Smart account address:', address)

wallet.dispose()
```

### Authenticated bundlers and paymasters

Some providers require an API key sent as an HTTP header. Pass `bundlerHeaders` and/or
`paymasterHeaders` to attach headers to every request to those services:

```javascript
const wallet = new WalletManagerEvmErc4337(seedPhrase, {
  chainId: 11155111,
  provider: 'https://sepolia.drpc.org',
  bundlerUrl: 'https://bundler.example.com/rpc',
  bundlerHeaders: { Authorization: 'Bearer YOUR_KEY' },
  safeModulesVersion: '0.3.0',
  isSponsored: true,
  paymasterUrl: 'https://paymaster.example.com/rpc',
  paymasterHeaders: { Authorization: 'Bearer YOUR_KEY' },
})
```

Both fields are optional. When omitted, requests are sent without extra headers, so providers
that authenticate via the URL (e.g. an `apikey` query parameter) keep working unchanged.

## Key Capabilities

- **ERC-4337 Account Abstraction**: Full implementation of the ERC-4337 standard
- **Multiple Gas Payment Modes**: Pay fees with native coins, ERC-20 tokens via paymaster, or sponsored transactions
- **UserOperation Management**: Create and send UserOperations through bundlers
- **Authenticated Bundlers & Paymasters**: Attach custom HTTP headers (e.g. `Authorization`) to bundler and paymaster requests
- **BIP-44 Derivation Paths**: Standard Ethereum derivation (m/44'/60')
- **Multi-Account Management**: Derive multiple smart accounts from a single seed phrase
- **ERC-20 Token Support**: Query balances and transfer tokens via UserOperations
- **Message Signing**: Sign messages and typed data as the Safe (ERC-1271 / SafeMessage, wrapped in ERC-6492 until the Safe is deployed), and verify them against the Safe
- **Per-Call Config Overrides**: Switch gas payment modes on a per-transaction basis
- **Parallel Nonce Lanes**: Send independent operations concurrently via ERC-4337 two-dimensional nonces (`parallel: true` or a reusable `nonceKey`)
- **Secure Memory Disposal**: Clear private keys from memory when done
- **Pluggable Signers**: Use a seed phrase, a derivable signer, or a private-key signer as the safe's owner

## Signers

The safe's owner can be any evm signer, not just a seed phrase. The signers are re-exported from `@tetherto/wdk-wallet-evm-erc-4337/signers`, so you don't need to install `@tetherto/wdk-wallet-evm` yourself.

```javascript
import WalletManagerEvmErc4337, { WalletAccountEvmErc4337 } from '@tetherto/wdk-wallet-evm-erc-4337'
import { PrivateKeySignerEvm, SeedSignerEvm } from '@tetherto/wdk-wallet-evm-erc-4337/signers'

// The default signer must be derivable.
const wallet = new WalletManagerEvmErc4337(new SeedSignerEvm(seedPhrase, "m/44'/60'"), config)

// Other signers are registered by name.
wallet.addSigner('treasury', new PrivateKeySignerEvm(privateKey))
const treasury = await wallet.getAccount('treasury')

// Standalone accounts, without a wallet manager.
const account = WalletAccountEvmErc4337.fromPrivateKey(privateKey, config)
```

**Notes:**
- A wallet created from a seed wipes its default signer on `dispose()`. Signers you supply are never wiped by the wallet, and an account wipes a signer you give it only with `shouldWipeSignerOnDisposal: true`.
- The safe's address is predicted from the signer's `getAddress()` on first use, so signers that only provide their address asynchronously (e.g. hardware signers) are supported.
- `account.path` and `account.keyPair` are `null` for signers without a derivation path or key material.

## Signature Formats

`sign()` and `signTypedData()` sign as the Safe, so the Safe's ERC-1271 `isValidSignature` accepts the signature:

- **Deployed Safe:** a plain ERC-1271 (SafeMessage) signature.
- **Safe not deployed yet:** the same signature wrapped in an [ERC-6492](https://eips.ethereum.org/EIPS/eip-6492) signature, which also carries the call that deploys the Safe. ERC-6492-aware verifiers (e.g. viem's `verifyMessage` / `verifyTypedData`) simulate the deployment and check it, so third parties can verify signatures from a Safe that has no code yet.

`verify()` and `verifyTypedData()` accept both formats.

A verifier that doesn't support ERC-6492 can't check a wrapped signature. This matters when a contract checks the signature through the Safe's `isValidSignature` after the Safe is deployed, e.g. a Permit2 permit or an order (CoW, Seaport, UniswapX) signed before the Safe's first transaction and settled later. Unwrap the signature for those:

```javascript
import { WalletAccountReadOnlyEvmErc4337 } from '@tetherto/wdk-wallet-evm-erc-4337'

const signature = await account.signTypedData(permit)

// The ERC-1271 signature; signatures that are not wrapped are returned unchanged.
const erc1271Signature = WalletAccountReadOnlyEvmErc4337.unwrapErc6492Signature(signature)
```

## Binding to an Existing Safe

A safe's address is derived from its owners, so after an owner change (key rotation, a recovery module) the new owner's key predicts a different, undeployed safe. Bind the account to the existing safe instead:

```javascript
// Through the wallet manager (and WDK's registerWallet)
const wallet = new WalletManagerEvmErc4337(newSeedPhrase, {
  ...config,
  safeAddresses: {
    // The account derived at this path from the default signer (getAccount(0))
    "0'/0/0": '0xYourSafe...',
    // The account derived at this path from the signer named 'seed-signer-1'
    "seed-signer-1:0'/0/0": '0xYourOtherSafe...',
    // The account bound to the signer named 'private-key-signer-1'
    'private-key-signer-1': '0xYourThirdSafe...'
  }
})

// Or on a single account
const account = new WalletAccountEvmErc4337(signer, { ...config, safeAddress: '0xYourSafe...' })
```

**Notes:**
- `safeAddresses` keys are the manager's account cache keys: the path as given to `getAccountByPath` (`"0'/0/0"`, which `getAccount(0)` also uses), prefixed with `"<signerName>:"` for a named signer, or just `"<signerName>"` for the account bound to a named signer.
- Unless the address is the signer's own predicted safe, the first sign or send checks that a safe is deployed there and counts the signer among its owners, and throws a `ConfigurationError` otherwise. Quotes skip this check.

## Concurrent / Parallel Sends (nonce lanes)

By default every send uses the account's key-0 nonce, so it is sequential — a second send fired before the first is mined would collide on the nonce. To send independent operations concurrently, put each in its own **nonce lane** (an ERC-4337 two-dimensional nonce: a 192-bit `key` with its own sequence). Ops in different keys have no ordering constraint and validate independently, so they can be submitted at the same time.

```javascript
// parallel: true → each send gets a fresh random lane (sequence 0). Fire them together:
const [a, b] = await Promise.all([
  account.sendTransaction({ to: '0x...', value: 0n }, { parallel: true }),
  account.sendTransaction({ to: '0x...', value: 0n }, { parallel: true })
])

// nonceKey: a string is a reusable named lane (same label resumes the same lane across sessions);
// a bigint is used as the raw uint192 key. Same key = ordered; different keys = parallel.
await account.sendTransaction(tx, { nonceKey: 'payments' })
await account.sendTransaction(tx, { nonceKey: 1n })
```

Both options can also be set at construction (`new WalletManagerEvmErc4337(seed, { ..., parallel: true })`) and overridden per call. Precedence: `nonceKey` > `parallel` > default (key 0).

**Notes:**
- **Deploy the account first.** A Safe smart account is deployed by its first UserOperation (which carries the init code). Concurrent sends from an **undeployed** account can't each carry the init code, so let one send land (deploying the account) before firing parallel lanes.
- **Requires a bundler that accepts parallel keys** (Pimlico and Candide both do). There is no SDK-side lane limit; respect your bundler's cap (e.g. Pimlico allows up to 100 parallel).
- **Per-sender mempool cap (≈4).** Per [ERC-7562](https://eips.ethereum.org/EIPS/eip-7562), a standard bundler mempool holds at most **4** in-flight UserOperations from a single sender at once (`SAME_SENDER_MEMPOOL_COUNT = 4`). Firing more than 4 lanes concurrently may be rejected until earlier ops mine. This is a mempool validation limit, separate from parallel-key support, and can be raised by the bundler operator if needed.
- `parallel: true` mints a **new** EntryPoint nonce slot per send (a one-time gas cost per lane; permanent state). For repeated parallel workloads, reuse a fixed set of lanes with `nonceKey` labels instead of a fresh key every time.
- **Retrying a failed send.** `parallel: true` picks a new random lane for every send, so a retry can never replace an operation that already reached the bundler, and both can land (a double payment). If a send fails after the operation was signed, the error carries its hash as `error.userOperationHash`. Check that operation with `getTransactionReceipt(error.userOperationHash)` before sending again, or retry on a fixed lane (`nonceKey`) so the retry targets the same nonce.
- A single lane is still **sequential**. Two concurrent sends sharing the same `nonceKey` collide on the sequence: the second is typically still **accepted by the bundler and returns a hash, yet can never mine** — its hash never resolves to a receipt and no error is thrown (a silent phantom hash). To run operations concurrently, give each its **own lane** (`parallel: true`, or distinct `nonceKey`s). If operations must share a lane, either **await each send's receipt before firing the next**, or **batch them into a single UserOperation** by passing an array to `sendTransaction([tx1, tx2, ...])` — batched calls execute atomically, in order, under one nonce.

## Fees

The `fee` returned by `quoteSendTransaction`, `quoteTransfer`, `sendTransaction`, `transfer` and `approve` is not the cost paid. What it holds depends on how gas is paid:

| Mode | `fee` | Unit |
| --- | --- | --- |
| Native coins | The quoted maximum gas cost plus a 20% tolerance, an upper bound | wei |
| Paymaster token | The paymaster's quoted token cost plus a 20% tolerance, an upper bound | Paymaster token base units |
| Sponsored | `0n`, as the sponsor pays the gas | |

If the paymaster provider is not recognized as Pimlico or Candide from its URL, no token quote is available and `fee` is the native gas ceiling plus a 20% tolerance, in wei.

For an already signed user operation passed to `quoteSendTransaction` or `sendTransaction`, `fee` is read from the operation itself: the approved paymaster token amount in paymaster token mode, `0n` when sponsored, and the native gas ceiling otherwise. If a paymaster token approval cannot be decoded from the operation, the value is the native gas ceiling in wei.

`transferMaxFee` and `transactionMaxFee` are checked against this value, except for sponsored calls and for `sendTransaction` with an already signed user operation, where the check is skipped. Do not record or display `fee` as what was paid. Once the user operation is mined, `getTransaction(hash)` returns its actual gas cost (`actualGasCost`, in wei) as `fee`, and `waitForTransaction` returns the same `fee`. In paymaster token mode this is not the amount of tokens charged, and in sponsored mode it is what the sponsor paid.

## Compatibility

- **Ethereum Mainnet** and testnets (Sepolia)
- **Layer 2 Networks**: Arbitrum, Optimism, Base
- **Other EVM Chains**: Polygon, Avalanche C-Chain, and any EVM-compatible chain with ERC-4337 support

## Documentation

| Topic | Description | Link |
|-------|-------------|------|
| Overview | Module overview and feature summary | [Wallet EVM ERC-4337 Overview](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337) |
| Usage | End-to-end integration walkthrough | [Wallet EVM ERC-4337 Usage](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/usage) |
| Configuration | Provider, bundler, paymaster, and network setup | [Wallet EVM ERC-4337 Configuration](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/configuration) |
| API Reference | Complete class and type reference | [Wallet EVM ERC-4337 API Reference](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/api-reference) |

## Examples

| Example | Description |
|---------|-------------|
| [Create Wallet](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/create-wallet.ts) | Initialize ERC-4337 wallets with paymaster token and native coins modes |
| [Manage Accounts](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/manage-accounts.ts) | Work with multiple smart accounts and custom derivation paths |
| [Check Balances](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/check-balances.ts) | Query native token and ERC-20 balances for smart accounts |
| [Read-Only Account](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/read-only-account.ts) | Monitor smart account balances and estimate fees without a private key |
| [Send Transaction](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/send-transaction.ts) | Send transactions via UserOperations through the bundler |
| [Token Transfer](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/token-transfer.ts) | Transfer ERC-20 tokens via UserOperations with gas mode overrides |
| [Sign & Verify Message](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/sign-verify-message.ts) | Sign messages and verify signatures with ERC-4337 accounts |
| [Fee Management](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/fee-management.ts) | Retrieve current bundler fee rates |
| [Memory Management](https://github.com/tetherto/wdk-examples/blob/main/wallet-evm-erc-4337/memory-management.ts) | Securely dispose smart wallets and clear private keys from memory |

> For detailed walkthroughs, see the [Usage Guide](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/usage).
> See all runnable examples in the [wdk-examples](https://github.com/tetherto/wdk-examples) repository.

## Community

Join the [WDK Discord](https://discord.gg/arYXDhHB2w) to connect with other developers.

## Support

For support, please [open an issue](https://github.com/tetherto/wdk-wallet-evm-erc-4337/issues) on GitHub or reach out via [email](mailto:wallet-info@tether.io).

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

This project is licensed under the Apache License 2.0 - see the [LICENSE](LICENSE) file for details.
