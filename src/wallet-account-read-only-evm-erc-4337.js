// Copyright 2024 Tether Operations Limited
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

'use strict'

import { AbiCoder, Contract, Interface, TypedDataEncoder, ZeroAddress, concat, dataLength, dataSlice, getAddress, hashMessage, isAddress, isError, isHexString, verifyTypedData } from 'ethers'

import { WalletAccountReadOnly, NoSuchElementError, ProviderRequiredError, TransactionError, TransactionErrorReason, UnsupportedOperationError, ValueError } from '@tetherto/wdk-wallet'

import { WalletAccountReadOnlyEvm } from '@tetherto/wdk-wallet-evm'

import {
  // eslint-disable-next-line camelcase
  SafeAccountV0_3_0 as SafeAccount030,
  AbstractionKitError,
  Bundler,
  Erc7677Paymaster,
  HttpTransport,
  ENTRYPOINT_V7,
  SAFE_MESSAGE_MODULE_TYPE,
  calculateUserOperationMaxGasCost
} from 'abstractionkit'

/** @typedef {import('abstractionkit').InitCodeOverrides} InitCodeOverrides */
/** @typedef {import('abstractionkit').MetaTransaction} MetaTransaction */
/** @typedef {import('abstractionkit').SafeAccountV0_3_0} SafeAccountV0_3_0 */

import { ConfigurationError } from './errors.js'

const USER_OPERATION_EVENT_IFACE = new Interface([
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)'
])

const ERC1271_MAGIC_VALUE = '0x1626ba7e'

const ERC1271_ABI = [
  'function isValidSignature(bytes32 _dataHash, bytes _signature) view returns (bytes4)'
]

const ERC6492_MAGIC_BYTES = '0x' + '6492'.repeat(16)

const ERC6492_WRAPPER_TYPES = ['address', 'bytes', 'bytes']

const JSON_RPC_METHOD_NOT_FOUND = -32601

const PaymasterMode = {
  NATIVE: 'native',
  SPONSORED: 'sponsored',
  TOKEN: 'token'
}

export const FEE_TOLERANCE_COEFFICIENT = 120n

/** @typedef {import('ethers').Provider} Provider */
/** @typedef {import('ethers').Eip1193Provider} Eip1193Provider */

/** @typedef {import('@tetherto/wdk-wallet-evm').TransactionResult} TransactionResult */
/** @typedef {import('@tetherto/wdk-wallet-evm').TransferOptions} TransferOptions */
/** @typedef {import('@tetherto/wdk-wallet-evm').TransferResult} TransferResult */

/** @typedef {import('@tetherto/wdk-wallet-evm').EvmTransactionReceipt} EvmTransactionReceipt */

/** @typedef {import('@tetherto/wdk-wallet-evm').TypedData} TypedData */

/** @typedef {import('abstractionkit').UserOperationReceiptResult} UserOperationReceipt */
/** @typedef {import('abstractionkit').UserOperationV7} UserOperationV7 */
/** @typedef {import('abstractionkit').TokenQuote} TokenQuote */

/** @typedef {import('@tetherto/wdk-wallet').TransactionReceipt} TransactionReceipt */
/** @typedef {import('@tetherto/wdk-wallet').WaitForTransactionOptions} WaitForTransactionOptions */

/**
 * The ERC-4337-specific fields added to a normalized transaction receipt.
 *
 * @typedef {Object} EvmErc4337TransactionDetails
 * @property {number} confirmations - The number of confirmations (0 while pending or dropped).
 * @property {EvmTransactionReceipt | null} receipt - The native ethers receipt, or null while the user operation is pending or dropped.
 * @property {UserOperationReceipt | null} userOperationReceipt - The user operation receipt, or null while pending or unavailable.
 */

/**
 * @typedef {Object} BuiltUserOperation
 * @property {UserOperationV7} userOp - The fully-populated UserOperation ready to sign.
 * @property {SafeAccountV0_3_0} smartAccount - The Safe account that will execute the operation.
 * @property {'native' | 'sponsored' | 'token'} mode - The paymaster mode used to build the operation.
 * @property {bigint} chainId - The chain id captured at build time.
 * @property {TokenQuote} [tokenQuote] - The paymaster token quote, present only in token mode.
 */

/**
 * An EVM transaction shape used to build an ERC-4337 UserOperation.
 *
 * @typedef {Object} EvmErc4337Transaction
 * @property {string} to - The call's recipient.
 * @property {number | bigint} value - The amount of native coin to send to the recipient (in wei).
 * @property {string} [data] - The call's data in hex format.
 * @property {number | bigint} [callGasLimit] - If set, overrides the user operations' call gas limit.
 * @property {number | bigint} [verificationGasLimit] - If set, overrides the user operations' verification gas limit.
 * @property {number | bigint} [preVerificationGas] - If set, overrides the user operations' pre-verification gas.
 * @property {number | bigint} [maxFeePerGas] - If set, overrides the user operations' max fee per gas (EIP-1559 cap). Treated as a pair with `maxPriorityFeePerGas`: setting either disables the bundler-fetched fee fallback for both.
 * @property {number | bigint} [maxPriorityFeePerGas] - If set, overrides the user operations' max priority fee per gas. Treated as a pair with `maxFeePerGas`: setting either disables the bundler-fetched fee fallback for both.
 */

/**
 * Gas-related UserOperationV7 overrides. Numeric fields accept `number` or `bigint`; numbers are
 * coerced to `bigint` by `_extractGasOverrides` before the operation is built. All fields are
 * optional; absent fields fall back to the bundler-fetched gas price (fee pair) or the bundler's
 * gas estimation (gas limits).
 *
 * @typedef {Object} EvmErc4337GasOverrides
 * @property {number | bigint} [callGasLimit] - Override for the UserOperation's call gas limit.
 * @property {number | bigint} [verificationGasLimit] - Override for the UserOperation's verification gas limit.
 * @property {number | bigint} [preVerificationGas] - Override for the UserOperation's pre-verification gas.
 * @property {number | bigint} [maxFeePerGas] - Override for the UserOperation's max fee per gas (EIP-1559 cap).
 * @property {number | bigint} [maxPriorityFeePerGas] - Override for the UserOperation's max priority fee per gas.
 */

/**
 * The options of a token transfer, extended with the optional UserOperationV7 gas overrides.
 *
 * @typedef {TransferOptions & EvmErc4337GasOverrides} EvmErc4337TransferOptions
 */

/**
 * A single explicit UserOperationV7 `nonce`, combined with `EvmErc4337GasOverrides` for the build
 * step to place the operation in a specific two-dimensional nonce lane. The `nonce` is derived
 * internally from the account's `parallel`/`nonceKey` configuration, never from user-supplied
 * transaction fields.
 *
 * @typedef {Object} Nonce
 * @property {number | bigint} [nonce] - Full 256-bit UserOperation nonce (`key << 64 | sequence`) placing the op in a specific lane. Omitted for default (key-0) sends, in which case the account fetches the current on-chain nonce.
 */

/**
 * @typedef {Object} OnChainIdentifier
 * @property {string} project - The project name included in the 50-byte on-chain marker.
 * @property {'Web' | 'Mobile' | 'Safe App' | 'Widget'} [platform] - The platform type (default: 'Web').
 * @property {string} [tool] - The tool name used to create the UserOperation.
 * @property {string} [toolVersion] - Semver-style tool version string included in the on-chain marker (e.g. "1.0.0").
 */

/**
 * @typedef {Object} EvmErc4337WalletCommonConfig
 * @property {number} chainId - The blockchain's id (e.g., 1 for ethereum).
 * @property {string | Provider | Eip1193Provider | Array<string | Provider | Eip1193Provider>} provider - The url of the rpc provider, an already-built ethers `Provider` (reused as-is), or an instance of a class that implements eip-1193. It's also possible to provide an array of these instead. In such case, connection errors will cause the wallet to automatically fallback on the next provider in the list.
 * @property {number} [retries] - If set and if 'provider' is a list of urls or EIP 1193 providers, the number of additional retry attempts after the initial call fails. Total attempts = `1 + retries`. For example, `retries: 3` with 4 providers will try each provider once before throwing. If `retries` exceeds the number of providers, the failover will loop back and retry already-failed providers in round-robin order. Default: 3.
 * @property {string} bundlerUrl - The url of the bundler service.
 * @property {Record<string, string>} [bundlerHeaders] - Optional HTTP headers sent on every request to the bundler (e.g. `{ Authorization: 'Bearer <key>' }`). Use for bundlers that require authentication.
 * @property {string} safeModulesVersion - Version of the Safe 4337 module set to deploy with the account (e.g. "0.3.0"). Determines the module addresses used in init code.
 * @property {OnChainIdentifier | string} [onChainIdentifier] - Optional on-chain identifier. Appends a 50-byte project marker to every UserOperation callData. Pass a string to reuse it as the project name, or a full object for more control.
 * @property {boolean} [parallel] - When true, each send is placed in a fresh, independent nonce lane (a random 192-bit key at sequence 0) so concurrent or back-to-back sends don't collide on the nonce. Ordering between such sends is not guaranteed and each consumes a new EntryPoint nonce slot. Ignored when `nonceKey` is set. Overridable per call.
 * @property {number | bigint | string} [nonceKey] - Send in an explicit nonce lane. A string is hashed to a deterministic key — a reusable named lane that resumes the same sequence across sessions; a number or bigint is used as the raw uint192 key and must be within the uint192 range (0 to 2^192 - 1), otherwise the send throws (pass a bigint or string for keys above 2^53). Sends sharing a key are ordered sequentially; different keys run in parallel. Overridable per call.
 */

/**
 * @typedef {Object} EvmErc4337WalletPaymasterTokenConfig
 * @property {false} [isSponsored] - Whether the paymaster is sponsoring the account.
 * @property {false} [useNativeCoins] - Whether to use native coins instead of a paymaster to pay for gas fees.
 * @property {string} paymasterUrl - The url of the paymaster service.
 * @property {Record<string, string>} [paymasterHeaders] - Optional HTTP headers sent on every request to the paymaster (e.g. `{ Authorization: 'Bearer <key>' }`). Use for paymasters that require authentication.
 * @property {string} paymasterAddress - The address of the paymaster smart contract.
 * @property {Object} paymasterToken - The paymaster token configuration. An operation that approves the paymaster approves exactly its fee in this token.
 * @property {string} paymasterToken.address - The address of the paymaster token.
 * @property {number | bigint} [transferMaxFee] - The maximum fee amount for transfer operations.
 * @property {number | bigint} [transactionMaxFee] - The maximum fee amount for sendTransaction and signTransaction operations.
 */

/**
 * @typedef {Object} EvmErc4337WalletSponsorshipPolicyConfig
 * @property {true} isSponsored - Whether the paymaster is sponsoring the account.
 * @property {false} [useNativeCoins] - Whether to use native coins instead of a paymaster to pay for gas fees.
 * @property {string} paymasterUrl - The url of the paymaster service.
 * @property {Record<string, string>} [paymasterHeaders] - Optional HTTP headers sent on every request to the paymaster (e.g. `{ Authorization: 'Bearer <key>' }`). Use for paymasters that require authentication.
 * @property {string} [sponsorshipPolicyId] - Identifier of the paymaster sponsorship policy to apply (provider-specific). Optional; some paymasters infer the policy from the project key.
 */

/**
 * @typedef {Object} EvmErc4337WalletNativeCoinsConfig
 * @property {false} [isSponsored] - Whether the paymaster is sponsoring the account.
 * @property {true} useNativeCoins - Whether to use native coins instead of a paymaster to pay for gas fees.
 * @property {number | bigint} [transferMaxFee] - The maximum fee amount for transfer operations.
 * @property {number | bigint} [transactionMaxFee] - The maximum fee amount for sendTransaction and signTransaction operations.
 */

/**
 * @typedef {EvmErc4337WalletCommonConfig & (EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig)} EvmErc4337WalletConfig
 */

export const SALT_NONCE = '0x69b348339eea4ed93f9d11931c3b894c8f9d8c7663a053024b11cb7eb4e5a1f6'

const SAFE_MODULES_MAP = {
  '0.3.0': {
    safe4337ModuleAddress: '0x75cf11467937ce3F2f357CE24ffc3DBF8fD5c226',
    safeModuleSetupAddress: '0x2dd68b007B46fBe91B9A7c3EDa5A7a1063cB5b47'
  }
}

const PINNED_SAFE_ADDRESS = Symbol('pinnedSafeAddress')

export default class WalletAccountReadOnlyEvmErc4337 extends WalletAccountReadOnly {
  /**
   * Creates a new read-only evm [erc-4337](https://www.erc4337.io/docs) wallet account.
   *
   * `address` is the safe owner's address; the account's own address is the counterfactual safe address derived
   * from it. To read a safe whose address is already known, use {@link fromSafeAddress}.
   *
   * @param {string} address - The safe owner's evm address.
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} config - The configuration object.
   * @throws {ValueError} If `address` is not a well-formed evm address.
   * @throws {ValueError} If the `provider` option is set to an empty array.
   * @throws {ConfigurationError} If `config.safeModulesVersion` is not in the supported set.
   */
  constructor (address, config) {
    if (!SAFE_MODULES_MAP[config.safeModulesVersion]) {
      throw new ConfigurationError(`Unsupported safe modules version: ${config.safeModulesVersion}`)
    }

    const { [PINNED_SAFE_ADDRESS]: pinnedSafeAddress, ...unpinnedConfig } = config
    const [accountConfig, ownerAccountAddress] = address && !pinnedSafeAddress
      ? [config, address]
      : [unpinnedConfig, undefined]

    super(pinnedSafeAddress ?? (address ? WalletAccountReadOnlyEvmErc4337.predictSafeAddress(address, config) : undefined), accountConfig)

    /**
     * The read-only evm erc-4337 wallet account configuration.
     *
     * @protected
     * @type {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>}
     */
    this._config = accountConfig

    /**
     * Cached AbstractionKit bundler.
     *
     * @protected
     * @type {Bundler | undefined}
     */
    this._bundler = undefined

    /**
     * The chain id.
     *
     * @protected
     * @type {bigint | undefined}
     */
    this._chainId = undefined

    /**
     * Cached Erc7677Paymaster instances keyed by URL.
     *
     * @protected
     * @type {Map<string, Erc7677Paymaster>}
     */
    this._paymasters = new Map()

    /**
     * The safe owner's address, or `undefined` when the account was created from a safe address.
     *
     * @protected
     * @type {string | undefined}
     */
    this._ownerAccountAddress = ownerAccountAddress

    /**
     * The shared ethers provider used to interact with the blockchain. A single instance is
     * built here (or reused from the manager) and passed to every nested `WalletAccountReadOnlyEvm`
     * so accounts do not open their own connection.
     *
     * @protected
     * @type {Provider}
     */
    this._provider = this._buildProvider(this._config)

    /**
     * The EIP-1193 view of {@link _provider} that abstractionkit (Safe4337Pack) requires. Built
     * once and backed by the same underlying connection as {@link _provider}.
     *
     * @protected
     * @type {Eip1193Provider | null}
     */
    this._eip1193Provider = WalletAccountReadOnlyEvmErc4337._buildEip1193Provider(this._provider, this._config)

    /** @private */
    this._deployedSmartAccount = undefined

    /** @private */
    this._safeDeployed = false

    /** @private */
    this._evmReadOnlyAccount = undefined
  }

  /**
   * Predicts the address of a safe account.
   *
   * @param {string} owner - The safe owner's address.
   * @param {Pick<EvmErc4337WalletConfig, 'safeModulesVersion' | 'onChainIdentifier'>} config - The safe configuration.
   * @throws {ValueError} If `owner` is not a well-formed evm address.
   * @returns {string} The Safe address.
   */
  static predictSafeAddress (owner, config) {
    if (!isAddress(owner)) {
      throw new ValueError(`Invalid owner address: '${owner}'.`)
    }

    const overrides = WalletAccountReadOnlyEvmErc4337._getInitCodeOverrides(config)
    return SafeAccount030.createAccountAddress([owner], overrides)
  }

  /**
   * Creates a read-only account for a safe whose address is already known.
   *
   * The address is used as the account's own address, so balances, allowances and quotes resolve against that
   * safe. Its owner is unknown to the account, so the safe must already be deployed for {@link verify},
   * {@link verifyTypedData}, {@link quoteSendTransaction} and {@link quoteTransfer}.
   *
   * @param {string} safeAddress - The safe's evm address. Normalized to its checksummed form.
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} config - The configuration object.
   * @throws {ValueError} If `safeAddress` is not a well-formed evm address.
   * @throws {ValueError} If the `provider` option is set to an empty array.
   * @throws {ConfigurationError} If `config.safeModulesVersion` is not in the supported set.
   * @returns {WalletAccountReadOnlyEvmErc4337} A read-only account whose address is `safeAddress`.
   */
  static fromSafeAddress (safeAddress, config) {
    if (!isAddress(safeAddress)) {
      throw new ValueError(`Invalid safe address: '${safeAddress}'.`)
    }

    return new WalletAccountReadOnlyEvmErc4337(undefined, { ...config, [PINNED_SAFE_ADDRESS]: getAddress(safeAddress) })
  }

  /**
   * Returns the ERC-1271 signature inside an [ERC-6492](https://eips.ethereum.org/EIPS/eip-6492) signature, as
   * returned by the account's `sign` and `signTypedData` methods while the safe is not deployed. Signatures that are
   * not ERC-6492 signatures are returned unchanged.
   *
   * Useful for verifiers that do not support ERC-6492 and check the signature through the safe's
   * `isValidSignature` once the safe is deployed (e.g. permits or orders settled on-chain after the deployment).
   *
   * @param {string} signature - The signature.
   * @throws {ValueError} If the signature ends with the ERC-6492 magic bytes, but is not a well-formed ERC-6492 signature.
   * @returns {string} The ERC-1271 signature.
   */
  static unwrapErc6492Signature (signature) {
    if (!isHexString(signature) || !signature.toLowerCase().endsWith(ERC6492_MAGIC_BYTES.slice(2))) {
      return signature
    }

    try {
      const wrapper = dataSlice(signature, 0, dataLength(signature) - dataLength(ERC6492_MAGIC_BYTES))
      const [, , innerSignature] = AbiCoder.defaultAbiCoder().decode(ERC6492_WRAPPER_TYPES, wrapper)

      return innerSignature
    } catch (error) {
      if (isError(error, 'BUFFER_OVERRUN') || isError(error, 'INVALID_ARGUMENT')) {
        throw new ValueError('Invalid ERC-6492 signature.')
      }

      throw error
    }
  }

  /**
   * Returns the account's eth balance.
   *
   * @returns {Promise<bigint>} The eth balance (in weis).
   */
  async getBalance () {
    const evmReadOnlyAccount = await this._getEvmReadOnlyAccount()

    return await evmReadOnlyAccount.getBalance()
  }

  /**
   * Returns the account balance for a specific token.
   *
   * @param {string} tokenAddress - The smart contract address of the token.
   * @returns {Promise<bigint>} The token balance (in base unit).
   */
  async getTokenBalance (tokenAddress) {
    const evmReadOnlyAccount = await this._getEvmReadOnlyAccount()

    return await evmReadOnlyAccount.getTokenBalance(tokenAddress)
  }

  /**
   * Returns the account balances for multiple tokens.
   *
   * @param {string[]} tokenAddresses - The smart contract addresses of the tokens.
   * @returns {Promise<Record<string, bigint>>} A mapping of token addresses to their balances (in base units).
   */
  async getTokenBalances (tokenAddresses) {
    const evmReadOnlyAccount = await this._getEvmReadOnlyAccount()

    return await evmReadOnlyAccount.getTokenBalances(tokenAddresses)
  }

  /**
   * Returns the account's balance for the paymaster token provided in the wallet account configuration.
   *
   * @returns {Promise<bigint>} The paymaster token balance (in base unit).
   * @throws {ConfigurationError} If no paymaster token is configured (sponsored or native-coins mode).
   */
  async getPaymasterTokenBalance () {
    const { paymasterToken } = this._config

    if (!paymasterToken) {
      throw new ConfigurationError('Paymaster token is not configured.')
    }

    return await this.getTokenBalance(paymasterToken.address)
  }

  /**
   * Quotes the costs of a send transaction operation.
   *
   * The result is cached internally for up to 2 minutes. If `sendTransaction` is called with the
   * same transaction within that window, the cached fee is reused without an additional RPC round-trip.
   *
   * In a batched call (`tx` passed as `[tx1, tx2, ...]`), only the gas overrides on `tx1` are
   * honored — a UserOperation has a single set of gas fields regardless of how many calls it batches.
   *
   * @param {EvmErc4337Transaction | EvmErc4337Transaction[]} tx - The transaction, or an array of multiple transactions to send in batch.
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} [config] - If set, overrides the given configuration options.
   * @returns {Promise<Omit<TransactionResult, 'hash'>>} The transaction's quotes. Its `fee` is an upper bound (the quoted cost plus a 20% tolerance), not the cost paid.
   * @throws {ConfigurationError} If the override `config` is invalid or has missing required fields.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {TransactionError} If the token paymaster reports AA50 (account does not hold the paymaster token).
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   * @throws {ConfigurationError} If the account was created from a safe address that is not deployed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   */
  async quoteSendTransaction (tx, config) {
    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to quote send transaction operations.')
    }

    const mergedConfig = { ...this._config, ...config }

    if (config) {
      this._validateConfig(mergedConfig)
    }

    const { isSponsored } = mergedConfig

    if (isSponsored) {
      return { fee: 0n }
    }

    const gasCostResult = await this._getUserOperationGasCost([tx].flat(), mergedConfig)

    const fee = BigInt(gasCostResult.fee) * FEE_TOLERANCE_COEFFICIENT / 100n

    return { fee }
  }

  /**
   * Quotes the costs of a transfer operation.
   *
   * The result is cached internally for up to 2 minutes. If `transfer` is called with the
   * same transaction within that window, the cached fee is reused without an additional RPC round-trip.
   *
   * @param {EvmErc4337TransferOptions} options - The transfer's options, including any UserOperationV7 gas/fee overrides to apply to the underlying transaction.
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} [config] - If set, overrides the given configuration options.
   * @returns {Promise<Omit<TransferResult, 'hash'>>} The transfer's quotes. Its `fee` is an upper bound (the quoted cost plus a 20% tolerance), not the cost paid.
   * @throws {ConfigurationError} If the override `config` is invalid or has missing required fields.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {TransactionError} If the token paymaster reports AA50 (account does not hold the paymaster token).
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   * @throws {ConfigurationError} If the account was created from a safe address that is not deployed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   */
  async quoteTransfer (options, config) {
    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to quote transfer operations.')
    }

    const tx = await WalletAccountReadOnlyEvmErc4337._getTransferTransaction(options)

    return await this.quoteSendTransaction(tx, config)
  }

  /**
   * Returns a transaction's receipt.
   *
   * @deprecated Use {@link getTransaction} instead, which returns a normalized, finality-based receipt. The raw ethers receipt and the user operation receipt remain available on its `receipt` and `userOperationReceipt` properties.
   * @param {string} hash - The user operation hash.
   * @returns {Promise<EvmTransactionReceipt | null>} – The receipt, or null if the transaction has not been included in a block yet.
   */
  async getTransactionReceipt (hash) {
    const bundler = this._getBundler()
    const evmReadOnlyAccount = await this._getEvmReadOnlyAccount()

    const result = await bundler.getUserOperationByHash(hash)
    if (!result || !result.transactionHash) return null

    return await evmReadOnlyAccount.getTransactionReceipt(result.transactionHash)
  }

  /**
   * Returns a normalized, finality-based receipt for a user operation. Finality and confirmations come from the bundling transaction; `success` and `fee` come from the user operation: from its receipt, else from its `UserOperationEvent` in the bundling transaction. They are left unset if neither is available.
   *
   * @param {string} hash - The user operation hash.
   * @returns {Promise<TransactionReceipt & EvmErc4337TransactionDetails>} The normalized receipt.
   * @throws {ValueError} If the hash is not a valid user operation hash.
   * @throws {NoSuchElementError} If no user operation has been found for the given hash.
   */
  async getTransaction (hash) {
    if (!isHexString(hash, 32)) {
      throw new ValueError(`Invalid user operation hash: '${hash}'.`)
    }

    const bundler = this._getBundler()

    const userOpByHash = await bundler.getUserOperationByHash(hash)
    if (!userOpByHash) {
      throw new NoSuchElementError(`No user operation found for '${hash}'.`)
    }

    if (!userOpByHash.transactionHash) {
      return {
        hash,
        finality: 'pending',
        confirmations: 0,
        receipt: null,
        userOperationReceipt: null
      }
    }

    const [evmReadOnlyAccount, userOpReceipt] = await Promise.all([
      this._getEvmReadOnlyAccount(),
      bundler.getUserOperationReceipt(hash)
    ])

    const info = await evmReadOnlyAccount.getTransaction(userOpByHash.transactionHash)

    // The bundling transaction's success and fee describe the whole bundle, not this user operation.
    const { success, fee, ...transaction } = info

    const outcome = userOpReceipt
      ? { success: userOpReceipt.success, fee: userOpReceipt.actualGasCost }
      : WalletAccountReadOnlyEvmErc4337._findUserOperationOutcome(hash, info.receipt)

    return {
      ...transaction,
      ...outcome,
      hash,
      userOperationReceipt: userOpReceipt
    }
  }

  /**
   * Blocks until a user operation reaches a terminal state (the requested finality target or `dropped`), or times out.
   *
   * @param {string} hash - The user operation hash.
   * @param {WaitForTransactionOptions} [options] - The wait options.
   * @returns {Promise<TransactionReceipt & EvmErc4337TransactionDetails>} The terminal receipt: the finality target reached (inspect `success` to tell success from revert; if it is not set, the outcome is unknown), or `dropped`.
   * @throws {TimeoutError} If the target is not reached before the timeout.
   */
  async waitForTransaction (hash, options = {}) {
    return await super.waitForTransaction(hash, options)
  }

  /**
   * Overrides the base default to allow for slower ERC-4337 bundling, inclusion, and confirmation.
   *
   * @type {number}
   */
  get defaultWaitTimeout () {
    return 180000
  }

  /**
   * Returns a user operation's receipt.
   *
   * @param {string} hash - The user operation hash.
   * @returns {Promise<UserOperationReceipt | null>} – The receipt, or null if the user operation has not been included in a block yet.
   */
  async getUserOperationReceipt (hash) {
    const bundler = this._getBundler()

    return await bundler.getUserOperationReceipt(hash)
  }

  /**
   * Returns the current allowance for the given token and spender.
   *
   * @param {string} token - The token's address.
   * @param {string} spender - The spender's address.
   * @returns {Promise<bigint>} The allowance.
   */
  async getAllowance (token, spender) {
    const readOnlyAccount = await this._getEvmReadOnlyAccount()

    return await readOnlyAccount.getAllowance(token, spender)
  }

  /**
   * Verifies a message's signature, as produced by the safe (ERC-1271 / SafeMessage). ERC-6492 signatures are
   * accepted too, and checked through the ERC-1271 signature they wrap.
   *
   * If the safe is deployed, the signature is checked on-chain through the safe's `isValidSignature`. Otherwise,
   * it is checked offline against the safe's owner.
   *
   * @param {string} message - The original message.
   * @param {string} signature - The signature to verify.
   * @throws {UnsupportedOperationError} If the account was created from a safe address whose safe is not deployed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   * @returns {Promise<boolean>} True if the signature is valid.
   */
  async verify (message, signature) {
    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to verify messages.')
    }

    return await this._verifySafeMessage(hashMessage(message), signature, 'verify(message, signature)')
  }

  /**
   * Verifies a typed data signature, as produced by the safe (ERC-1271 / SafeMessage). ERC-6492 signatures are
   * accepted too, and checked through the ERC-1271 signature they wrap.
   *
   * If the safe is deployed, the signature is checked on-chain through the safe's `isValidSignature`. Otherwise,
   * it is checked offline against the safe's owner.
   *
   * @param {TypedData} typedData - The typed data to verify.
   * @param {string} signature - The signature to verify.
   * @throws {UnsupportedOperationError} If the account was created from a safe address whose safe is not deployed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   * @returns {Promise<boolean>} True if the signature is valid.
   */
  async verifyTypedData (typedData, signature) {
    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to verify typed data.')
    }

    const hash = TypedDataEncoder.hash(typedData.domain, typedData.types, typedData.message)

    return await this._verifySafeMessage(hash, signature, 'verifyTypedData(typedData, signature)')
  }

  /**
   * Validates the configuration to ensure all required fields are present.
   *
   * @protected
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} config - The configuration to validate.
   * @throws {ConfigurationError} If the configuration is invalid or has missing required fields.
   * @returns {void}
   */
  _validateConfig (config) {
    const { isSponsored, useNativeCoins, paymasterUrl, paymasterAddress, paymasterToken } = config
    const missingFields = []

    if (isSponsored && useNativeCoins) {
      throw new ConfigurationError("Cannot use both 'isSponsored: true' and 'useNativeCoins: true'. Please use only one.")
    }

    if (!isSponsored && !useNativeCoins) {
      if (!paymasterUrl) {
        missingFields.push('paymasterUrl')
      }
      if (!paymasterAddress) {
        missingFields.push('paymasterAddress')
      }
      if (!paymasterToken) {
        missingFields.push('paymasterToken')
      }

      if (missingFields.length > 0) {
        throw new ConfigurationError(`Missing required paymaster token configuration fields: ${missingFields.join(', ')}.`)
      }
    } else if (isSponsored) {
      if (!paymasterUrl) {
        missingFields.push('paymasterUrl')
      }

      if (missingFields.length > 0) {
        throw new ConfigurationError(`Missing required sponsorship policy configuration fields: ${missingFields.join(', ')}.`)
      }
    }
  }

  /**
   * Builds a safe account instance for the current owner.
   *
   * @protected
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} [config] - The wallet configuration. Defaults to the instance configuration.
   * @throws {ConfigurationError} If the account was created from a safe address that is not deployed.
   * @returns {Promise<SafeAccountV0_3_0>} The safe account instance.
   */
  async _getSmartAccount (config = this._config) {
    if (this._deployedSmartAccount) return this._deployedSmartAccount

    const overrides = WalletAccountReadOnlyEvmErc4337._getInitCodeOverrides(config)
    const safeAddress = await this.getAddress()

    if (await this._isSafeDeployed()) {
      this._deployedSmartAccount = new SafeAccount030(safeAddress, overrides)
      return this._deployedSmartAccount
    }

    const ownerAddress = await this._getOwnerAddress()

    if (ownerAddress === undefined) {
      throw new ConfigurationError(`The safe at '${safeAddress}' is not deployed. Deploying it requires the owner's address, which an account created from a safe address does not have.`)
    }

    return SafeAccount030.initializeNewAccount([ownerAddress], overrides)
  }

  /**
   * Wraps a hash in the safe's SafeMessage EIP-712 typed data, which is what the safe's ERC-1271
   * `isValidSignature` expects its owners to have signed.
   *
   * @protected
   * @param {string} hash - The hash of the message or typed data (EIP-191 / EIP-712).
   * @returns {Promise<TypedData>} The SafeMessage typed data.
   */
  async _getSafeMessageTypedData (hash) {
    const [safeAddress, chainId] = await Promise.all([this.getAddress(), this._getChainId()])

    return {
      domain: { chainId: Number(chainId), verifyingContract: safeAddress },
      types: SAFE_MESSAGE_MODULE_TYPE,
      message: { message: hash }
    }
  }

  /**
   * Verifies a SafeMessage signature over a hash.
   *
   * @protected
   * @param {string} hash - The hash of the message or typed data (EIP-191 / EIP-712).
   * @param {string} signature - The signature to verify.
   * @param {string} methodName - The calling method's name, used in the error if verification is unsupported.
   * @throws {UnsupportedOperationError} If the safe is not deployed and its owner is unknown.
   * @returns {Promise<boolean>} True if the signature is valid.
   */
  async _verifySafeMessage (hash, signature, methodName) {
    try {
      signature = WalletAccountReadOnlyEvmErc4337.unwrapErc6492Signature(signature)
    } catch (error) {
      if (error instanceof ValueError) {
        return false
      }

      throw error
    }

    if (await this._isSafeDeployed()) {
      const safe = new Contract(await this.getAddress(), ERC1271_ABI, this._provider)

      try {
        const result = await safe.isValidSignature(hash, signature)

        return result.toLowerCase() === ERC1271_MAGIC_VALUE
      } catch (error) {
        if (WalletAccountReadOnlyEvmErc4337._isRejectedCallError(error)) {
          return false
        }

        throw error
      }
    }

    const ownerAddress = await this._getOwnerAddress()

    if (ownerAddress === undefined) {
      throw new UnsupportedOperationError(methodName)
    }

    const { domain, types, message } = await this._getSafeMessageTypedData(hash)

    try {
      const signer = verifyTypedData(domain, types, message, signature)

      return signer.toLowerCase() === ownerAddress.toLowerCase()
    } catch (error) {
      if (isError(error, 'INVALID_ARGUMENT')) {
        return false
      }

      throw error
    }
  }

  /**
   * Returns whether a contract call error means the contract rejected the call (revert, bad input or output),
   * rather than the call failing (e.g. a network error). ethers reports any EIP-1193 `eth_call` error as a CALL_EXCEPTION.
   *
   * @protected
   * @param {unknown} error - The error.
   * @returns {boolean} True if the contract rejected the call.
   */
  static _isRejectedCallError (error) {
    if (isError(error, 'INVALID_ARGUMENT') || isError(error, 'BAD_DATA')) {
      return true
    }

    if (!isError(error, 'CALL_EXCEPTION')) {
      return false
    }

    if (error.data && error.data !== '0x') {
      return true
    }

    const rpcError = error.info?.error

    return rpcError?.code === 3 || /revert/i.test(rpcError?.message ?? '')
  }

  /**
   * Wraps an ERC-1271 signature of a safe that is not deployed yet in an [ERC-6492](https://eips.ethereum.org/EIPS/eip-6492)
   * signature, so that verifiers can simulate the safe's deployment before calling its `isValidSignature`.
   *
   * @protected
   * @param {string} factory - The address of the factory that deploys the safe.
   * @param {string} factoryData - The calldata that deploys the safe through the factory.
   * @param {string} signature - The ERC-1271 signature.
   * @returns {string} The ERC-6492 signature.
   */
  static _wrapErc6492Signature (factory, factoryData, signature) {
    const wrapper = AbiCoder.defaultAbiCoder().encode(ERC6492_WRAPPER_TYPES, [factory, factoryData, signature])

    return concat([wrapper, ERC6492_MAGIC_BYTES])
  }

  /**
   * Returns whether the safe is deployed. A safe cannot be undeployed, so a positive result is cached.
   *
   * @protected
   * @returns {Promise<boolean>} True if the safe is deployed.
   */
  async _isSafeDeployed () {
    if (!this._safeDeployed) {
      this._safeDeployed = await SafeAccount030.isDeployed(await this.getAddress(), this._eip1193Provider)
    }

    return this._safeDeployed
  }

  /**
   * Returns the safe owner's address.
   *
   * @protected
   * @returns {Promise<string | undefined>} The owner's address, or `undefined` if the account was created from a safe address.
   */
  async _getOwnerAddress () {
    return this._ownerAccountAddress
  }

  /**
   * Builds the RPC transport for an AbstractionKit client (Bundler / Erc7677Paymaster).
   *
   * When `headers` are provided, the transport injects them on every request (e.g.
   * `{ Authorization: 'Bearer <key>' }` for authenticated bundlers/paymasters).
   *
   * @protected
   * @param {string} url - The bundler or paymaster RPC url.
   * @param {Record<string, string>} [headers] - Optional HTTP headers to inject on every request.
   * @returns {HttpTransport} An HttpTransport for the url, carrying the headers when set.
   */
  static _rpcTarget (url, headers) {
    return new HttpTransport(url, headers ? { headers } : {})
  }

  /**
   * Returns an AbstractionKit Bundler for querying UserOperations.
   *
   * @protected
   * @returns {Bundler} The bundler.
   */
  _getBundler () {
    if (!this._bundler) {
      const rpc = WalletAccountReadOnlyEvmErc4337._rpcTarget(this._config.bundlerUrl, this._config.bundlerHeaders)
      this._bundler = new Bundler(rpc)
    }
    return this._bundler
  }

  /** @private */
  _getPaymaster (url, headers, options = {}) {
    const key = JSON.stringify([url, headers ?? null])
    if (!this._paymasters.has(key)) {
      const provider = WalletAccountReadOnlyEvmErc4337._detectProvider(url)
      const rpc = WalletAccountReadOnlyEvmErc4337._rpcTarget(url, headers)
      this._paymasters.set(key, new Erc7677Paymaster(rpc, { ...options, provider }))
    }
    return this._paymasters.get(key)
  }

  /**
   * Returns the chain id, asserting the provider is on the configured network.
   *
   * The value is read once from the provider (`eth_chainId`), checked against
   * `config.chainId`, and cached. Every UserOperation is built and signed against
   * this value, so a provider reporting a different chain than the one the
   * application configured must fail here rather than produce a signature for the
   * wrong network.
   *
   * @protected
   * @returns {Promise<bigint>} - The chain id.
   * @throws {ConfigurationError} If the provider's chain id does not match `config.chainId`.
   */
  async _getChainId () {
    if (!this._chainId) {
      const chainId = BigInt(await this._eip1193Provider.request({ method: 'eth_chainId' }))

      if (this._config.chainId !== undefined && chainId !== BigInt(this._config.chainId)) {
        throw new ConfigurationError(
          `Provider is on chain ${chainId} but the wallet is configured for chain ${this._config.chainId}`
        )
      }

      this._chainId = chainId
    }

    return this._chainId
  }

  /**
   * Adapts an ethers provider (or failover aggregate) to the EIP-1193 interface required by
   * abstractionkit (Safe4337Pack), without constructing a new provider. Already-EIP-1193 objects
   * (e.g. a browser wallet or a `BrowserProvider`) are returned as-is; ethers providers are wrapped
   * so `request` forwards to `send`, reusing the same underlying connection.
   *
   * @protected
   * @param {Provider | Eip1193Provider} provider - The ethers provider (or EIP-1193 provider) to adapt.
   * @returns {Eip1193Provider} An EIP-1193-compatible provider that reuses the given client.
   */
  static _asEip1193 (provider) {
    if (typeof provider.request === 'function') {
      return provider
    }

    return {
      request ({ method, params }) {
        return provider.send(method, params ?? [])
      }
    }
  }

  /**
   * Builds the EIP-1193 view that abstractionkit needs. A caller-supplied EIP-1193 provider is
   * reused directly (so abstractionkit talks to it without an extra `BrowserProvider` round-trip);
   * otherwise the shared ethers provider is adapted so `request` forwards to `send`. Both share the
   * same underlying connection as {@link _provider}.
   *
   * @protected
   * @param {Provider} provider - The shared ethers provider built from `config`.
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} config - The configuration object.
   * @returns {Eip1193Provider | null} The EIP-1193 provider that reuses the given connection, or
   *   null if the account is not connected to a provider.
   */
  static _buildEip1193Provider (provider, config) {
    const { provider: configured } = config
    const source = configured && typeof configured.request === 'function' ? configured : provider

    if (!source) {
      return null
    }

    return WalletAccountReadOnlyEvmErc4337._asEip1193(source)
  }

  /**
   * Builds the single shared ethers provider from the configuration. Construction (url ->
   * `JsonRpcProvider`, EIP-1193 -> `BrowserProvider`, array -> failover) and the reuse of an
   * already-built provider are delegated to wdk-wallet-evm, so a manager can build one instance
   * and share it with every account.
   *
   * @protected
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} [config] - The configuration object.
   * @returns {Provider} The shared provider.
   * @throws {ValueError} If the `provider` option is set to an empty array.
   */
  _buildProvider (config = this._config) {
    if (Array.isArray(config.provider) && config.provider.length === 0) {
      throw new ValueError("The 'provider' option cannot be set to an empty list.")
    }

    return WalletAccountReadOnlyEvm._buildProvider(config)
  }

  /** @private */
  async _getEvmReadOnlyAccount () {
    if (!this._evmReadOnlyAccount) {
      const address = await this.getAddress()
      this._evmReadOnlyAccount = new WalletAccountReadOnlyEvm(address, {
        ...this._config,
        provider: this._provider
      })
    }

    return this._evmReadOnlyAccount
  }

  /**
   * Converts EVM transactions to AbstractionKit MetaTransaction calls.
   *
   * @protected
   * @param {EvmErc4337Transaction[]} txs - The transactions to convert.
   * @returns {MetaTransaction[]} The calls array for createUserOperation.
   */
  static _toMetaTransactions (txs) {
    return txs.map(tx => ({
      to: tx.to,
      value: tx.value !== undefined ? BigInt(tx.value) : 0n,
      data: tx.data ?? '0x'
    }))
  }

  /**
   * Builds the init code overrides from the wallet configuration.
   *
   * @protected
   * @param {Pick<EvmErc4337WalletConfig, 'safeModulesVersion' | 'onChainIdentifier'>} config - The wallet configuration fields used for init code generation.
   * @returns {InitCodeOverrides} The init code overrides for SafeAccount creation.
   */
  static _getInitCodeOverrides (config) {
    const { safeModulesVersion, onChainIdentifier } = config
    const modules = SAFE_MODULES_MAP[safeModulesVersion]

    const overrides = {
      c2Nonce: BigInt(SALT_NONCE),
      entrypointAddress: ENTRYPOINT_V7,
      safe4337ModuleAddress: modules.safe4337ModuleAddress,
      safeModuleSetupAddress: modules.safeModuleSetupAddress
    }

    if (onChainIdentifier) {
      overrides.onChainIdentifierParams = typeof onChainIdentifier === 'string'
        ? { project: onChainIdentifier }
        : onChainIdentifier
    }

    return overrides
  }

  /**
   * Builds a UserOperation with paymaster fields applied.
   *
   * @protected
   * @param {MetaTransaction[]} calls - The meta-transactions to include in the UserOperation.
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} config - The wallet configuration.
   * @param {EvmErc4337GasOverrides & Nonce} [txOverrides] - Optional UserOperationV7 gas overrides extracted from the input transaction(s), plus an optional explicit lane `nonce`.
   * @returns {Promise<BuiltUserOperation>} The built operation, signing context, and (in token mode) the paymaster quote.
   * @throws {ConfigurationError} If the account was created from a safe address that is not deployed.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   */
  async _buildUserOperation (calls, config, txOverrides = {}) {
    const chainId = await this._getChainId()
    const smartAccount = await this._getSmartAccount(config)

    const mode = WalletAccountReadOnlyEvmErc4337._resolvePaymasterMode(config)
    const provider = mode !== PaymasterMode.NATIVE
      ? WalletAccountReadOnlyEvmErc4337._detectProvider(config.paymasterUrl)
      : null

    const gasPrice = await this._fetchBundlerGasPrice(config.bundlerUrl, config.bundlerHeaders)

    const feePairOverridden = txOverrides.maxFeePerGas !== undefined || txOverrides.maxPriorityFeePerGas !== undefined
    const overrides = feePairOverridden
      ? { ...txOverrides }
      : { ...gasPrice, ...txOverrides }

    const bundlerRpc = WalletAccountReadOnlyEvmErc4337._rpcTarget(config.bundlerUrl, config.bundlerHeaders)
    const baseUserOp = (mode === PaymasterMode.NATIVE || provider === 'candide')
      ? await smartAccount.createUserOperation(calls, this._eip1193Provider, bundlerRpc, overrides)
      : await smartAccount.createUserOperation(calls, this._eip1193Provider, undefined, { skipGasEstimation: true, ...overrides })

    if (mode === PaymasterMode.NATIVE) {
      return { userOp: baseUserOp, smartAccount, mode, chainId }
    }

    const { userOp, tokenQuote } = await this._applyPaymasterToUserOp({
      mode, smartAccount, userOp: baseUserOp, config, chainId, txOverrides
    })
    return { userOp, smartAccount, mode, chainId, tokenQuote }
  }

  /**
   * Returns an evm transaction to execute the given token transfer, carrying any UserOperationV7
   * gas overrides set on the options.
   *
   * @protected
   * @param {EvmErc4337TransferOptions} options - The transfer's options, including any gas/fee overrides to carry onto the transaction.
   * @returns {Promise<EvmErc4337Transaction>} The ERC-20 transfer call as an evm transaction, with the options' gas overrides applied.
   */
  static async _getTransferTransaction (options) {
    const tx = await WalletAccountReadOnlyEvm._getTransferTransaction(options)

    return { ...tx, ...WalletAccountReadOnlyEvmErc4337._extractGasOverrides(options) }
  }

  /**
   * Extracts the optional UserOperationV7 gas overrides from a transaction or an options object.
   *
   * Only the fields actually consumed by AbstractionKit's `CreateUserOperationOverrides`
   * are picked. Numeric values are coerced to bigint.
   *
   * @protected
   * @param {EvmErc4337GasOverrides} [source] - The transaction or options object to read overrides from.
   * @returns {EvmErc4337GasOverrides} The overrides object (empty if `source` is falsy or has no override fields).
   */
  static _extractGasOverrides (source) {
    const overrides = {}
    if (!source) return overrides

    const fields = ['callGasLimit', 'verificationGasLimit', 'preVerificationGas', 'maxFeePerGas', 'maxPriorityFeePerGas']
    for (const field of fields) {
      if (source[field] !== undefined) overrides[field] = BigInt(source[field])
    }

    return overrides
  }

  /**
   * Determines whether an error from AbstractionKit is an AA50 paymaster funds error.
   *
   * Checked via `aaCode` first; falls back to matching the substring in `message` for
   * bundlers/paymasters that don't populate `aaCode`.
   *
   * @protected
   * @param {unknown} err - The error to inspect.
   * @returns {boolean} `true` if `err` represents an AA50 error.
   */
  static _isAA50Error (err) {
    return err instanceof AbstractionKitError && (err.aaCode === 'AA50' || err.message.includes('AA50'))
  }

  /**
   * Builds a UserOperation and returns its estimated gas cost.
   *
   * Returns the cost in the paymaster token when a token quote is available, otherwise in
   * native wei. Used by `quoteSendTransaction` and reused by `sendTransaction` via the cache.
   *
   * In a batched call, only `txs[0]`'s gas overrides are honored — a UserOperation
   * carries a single set of gas fields regardless of how many calls it batches.
   *
   * @protected
   * @param {EvmErc4337Transaction[]} txs - The EVM transactions to include in the UserOperation.
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} config - The wallet configuration to use for the build.
   * @returns {Promise<BuiltUserOperation & Omit<TransactionResult, 'hash'>>} The built operation plus its raw fee (no tolerance buffer applied).
   * @throws {TransactionError} If the token paymaster reports AA50 (account does not hold the paymaster token).
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   */
  async _getUserOperationGasCost (txs, config) {
    const calls = WalletAccountReadOnlyEvmErc4337._toMetaTransactions(txs)
    const txOverrides = WalletAccountReadOnlyEvmErc4337._extractGasOverrides(txs[0])

    try {
      const buildResult = await this._buildUserOperation(calls, config, txOverrides)

      const fee = buildResult.tokenQuote
        ? buildResult.tokenQuote.tokenCost
        : calculateUserOperationMaxGasCost(buildResult.userOp)

      return { fee, ...buildResult }
    } catch (error) {
      if (WalletAccountReadOnlyEvmErc4337._isAA50Error(error)) {
        throw new TransactionError(
          'Token paymaster requires the account to hold the paymaster token for fee estimation. ' +
          'Fund the account with the paymaster token before quoting.',
          { reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: error }
        )
      }
      throw error
    }
  }

  /**
   * Returns whether a user operation names a paymaster. A missing paymaster, `'0x'` and the zero address count as none.
   *
   * @private
   * @param {UserOperationV7} userOp - The built or signed user operation to check.
   * @returns {boolean} True if the user operation names a paymaster.
   */
  static _hasPaymaster (userOp) {
    return Boolean(userOp.paymaster) &&
      userOp.paymaster !== '0x' &&
      userOp.paymaster.toLowerCase() !== ZeroAddress
  }

  /** @private */
  static _findUserOperationOutcome (hash, receipt) {
    const { topicHash } = USER_OPERATION_EVENT_IFACE.getEvent('UserOperationEvent')

    const log = receipt?.logs.find(({ address, topics }) =>
      address.toLowerCase() === ENTRYPOINT_V7.toLowerCase() &&
      topics[0] === topicHash &&
      topics[1].toLowerCase() === hash.toLowerCase())

    const event = log && USER_OPERATION_EVENT_IFACE.parseLog(log).args

    return { success: event?.success, fee: event?.actualGasCost }
  }

  /** @private */
  static _resolvePaymasterMode (config) {
    if (config.useNativeCoins) return PaymasterMode.NATIVE
    if (config.isSponsored) return PaymasterMode.SPONSORED
    return PaymasterMode.TOKEN
  }

  /** @private */
  async _fetchBundlerGasPrice (bundlerUrl, bundlerHeaders) {
    if (WalletAccountReadOnlyEvmErc4337._detectProvider(bundlerUrl) !== 'pimlico') return undefined

    const erc7677 = new Erc7677Paymaster(WalletAccountReadOnlyEvmErc4337._rpcTarget(bundlerUrl, bundlerHeaders))
    const result = await erc7677.sendRPCRequest('pimlico_getUserOperationGasPrice', [])
    if (!result?.fast) return undefined

    return {
      maxFeePerGas: BigInt(result.fast.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(result.fast.maxPriorityFeePerGas)
    }
  }

  /** @private */
  static _detectProvider (url) {
    const detected = Erc7677Paymaster.detectProvider(url)
    if (detected) return detected
    if (url?.includes('pimlico')) return 'pimlico'
    if (url?.includes('candide')) return 'candide'
    return null
  }

  /** @private */
  async _applyPaymasterToUserOp ({ mode, smartAccount, userOp, config, chainId, txOverrides = {} }) {
    const erc7677 = this._getPaymaster(config.paymasterUrl, config.paymasterHeaders, { chainId: BigInt(chainId) })

    const context = mode === PaymasterMode.TOKEN
      ? { token: config.paymasterToken.address }
      : { sponsorshipPolicyId: config.sponsorshipPolicyId }

    // AbstractionKit quotes the token cost and adds the ERC-20 approval only for paymasters it recognizes,
    // or when it is given the token's exchange rate.
    if (mode === PaymasterMode.TOKEN && !WalletAccountReadOnlyEvmErc4337._detectProvider(config.paymasterUrl)) {
      context.exchangeRate = await this._getTokenExchangeRate(erc7677, config.paymasterToken.address)
    }

    const paymasterOverrides = { entrypoint: ENTRYPOINT_V7 }
    if (txOverrides.callGasLimit !== undefined) paymasterOverrides.callGasLimit = txOverrides.callGasLimit
    if (txOverrides.verificationGasLimit !== undefined) paymasterOverrides.verificationGasLimit = txOverrides.verificationGasLimit
    if (txOverrides.preVerificationGas !== undefined) paymasterOverrides.preVerificationGas = txOverrides.preVerificationGas
    if (mode === PaymasterMode.TOKEN) paymasterOverrides.approveAmountPercentageMultiplier = Number(FEE_TOLERANCE_COEFFICIENT - 100n)

    const bundlerRpc = WalletAccountReadOnlyEvmErc4337._rpcTarget(config.bundlerUrl, config.bundlerHeaders)
    const result = await erc7677.createPaymasterUserOperation(
      smartAccount,
      userOp,
      bundlerRpc,
      context,
      paymasterOverrides
    ).catch((error) => {
      // AbstractionKit throws this when the ERC-20 approval is not for the final paymaster.
      if (error instanceof AbstractionKitError && error.context?.approveSpender !== undefined) {
        const { approveSpender, finalPaymaster } = error.context

        throw new ConfigurationError(
          `paymasterAddress mismatch: the paymaster RPC quoted ${approveSpender} for the ERC-20 approval ` +
          `but returned ${finalPaymaster || 'no paymaster'}.`,
          { cause: error }
        )
      }

      throw error
    })

    const sponsoredOp = result.userOperation

    if (mode === PaymasterMode.SPONSORED && !WalletAccountReadOnlyEvmErc4337._hasPaymaster(sponsoredOp)) {
      throw new ConfigurationError('The paymaster RPC returned no paymaster for the sponsored user operation.')
    }

    if (mode === PaymasterMode.TOKEN &&
      sponsoredOp.paymaster?.toLowerCase() !== config.paymasterAddress.toLowerCase()) {
      throw new ConfigurationError(
        `paymasterAddress mismatch: configured ${config.paymasterAddress} but the paymaster RPC returned ${sponsoredOp.paymaster || 'no paymaster'}. ` +
        'The generated ERC-20 approval would target an unexpected paymaster.'
      )
    }

    return { userOp: sponsoredOp, tokenQuote: result.tokenQuote }
  }

  /**
   * Returns a paymaster's exchange rate for a token, read from its `pm_supportedERC20Tokens` response.
   *
   * @private
   * @param {Erc7677Paymaster} paymaster - The paymaster client to query.
   * @param {string} tokenAddress - The paymaster token's address, matched ignoring case.
   * @returns {Promise<bigint>} The number of the token's base units worth 1 unit of the native coin (10^18 wei).
   * @throws {ConfigurationError} If the paymaster replies that it does not support `pm_supportedERC20Tokens` (JSON-RPC error -32601).
   * @throws {ConfigurationError} If the paymaster gives no positive exchange rate for the token.
   */
  async _getTokenExchangeRate (paymaster, tokenAddress) {
    let response, cause

    try {
      response = await paymaster.sendRPCRequest('pm_supportedERC20Tokens', [ENTRYPOINT_V7])
    } catch (error) {
      if (!(error instanceof AbstractionKitError) || error.errno !== JSON_RPC_METHOD_NOT_FOUND) {
        throw error
      }

      cause = error
    }

    const token = response?.tokens?.find(({ address }) => address.toLowerCase() === tokenAddress.toLowerCase())

    let exchangeRate = 0n

    try {
      exchangeRate = BigInt(token?.exchangeRate ?? 0)
    } catch {}

    if (exchangeRate <= 0n) {
      throw new ConfigurationError(
        `The paymaster gave no exchange rate for the token ${tokenAddress}, so the fee cannot be quoted in it.`,
        { cause }
      )
    }

    return exchangeRate
  }
}
