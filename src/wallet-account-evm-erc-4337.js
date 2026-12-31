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

import { Contract, Interface, TypedDataEncoder, dataLength, dataSlice, getAddress, hashMessage, hexlify, isAddress, keccak256, randomBytes, toUtf8Bytes } from 'ethers'

import { DisposalError, MaximumFeeExceededError, ProviderRequiredError, TransactionError, TransactionErrorReason, UnsupportedOperationError, ValueError } from '@tetherto/wdk-wallet'

import { PrivateKeySignerEvm, SeedSignerEvm } from '@tetherto/wdk-wallet-evm/signers'

// eslint-disable-next-line camelcase
import { SafeAccountV0_3_0 as SafeAccount030, ENTRYPOINT_V7, calculateUserOperationMaxGasCost, fetchAccountNonce } from 'abstractionkit'

import WalletAccountReadOnlyEvmErc4337, { FEE_TOLERANCE_COEFFICIENT } from './wallet-account-read-only-evm-erc-4337.js'

import { ConfigurationError } from './errors.js'

/** @typedef {import('abstractionkit').UserOperationV7} UserOperationV7 */
/** @typedef {import('abstractionkit').SafeAccountV0_3_0} SafeAccountV0_3_0 */

/**
 * @internal
 * @typedef {Object} TransactionQuote
 * @property {bigint} fee - The estimated fee with tolerance buffer applied.
 * @property {number} createdAt - The timestamp when the quote was created.
 * @property {UserOperationV7} [userOp] - The built UserOperation, reusable by sendTransaction.
 * @property {SafeAccountV0_3_0} [smartAccount] - The smart account instance used to build the UserOperation.
 * @property {bigint} [chainId] - The chain id captured at quote time, used to sign the cached UserOperation for the right network.
 */

/** @typedef {import('@tetherto/wdk-wallet').IWalletAccount} IWalletAccount */

/** @typedef {import('@tetherto/wdk-wallet-evm').KeyPair} KeyPair */
/** @typedef {import('@tetherto/wdk-wallet-evm/signers').ISignerEvm} ISignerEvm */
/**
 * The options of a wallet account created from a signer.
 *
 * @typedef {Object} SignerOptions
 * @property {boolean} [shouldWipeSignerOnDisposal] - If true, wipes the signer given at construction on calls to the 'dispose' method.
 */

/** @typedef {import('@tetherto/wdk-wallet-evm').TransactionResult} TransactionResult */
/** @typedef {import('@tetherto/wdk-wallet-evm').TransferResult} TransferResult */
/** @typedef {import('@tetherto/wdk-wallet-evm').ApproveOptions} ApproveOptions */

/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').EvmErc4337Transaction} EvmErc4337Transaction */
/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').EvmErc4337GasOverrides} EvmErc4337GasOverrides */
/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').EvmErc4337TransferOptions} EvmErc4337TransferOptions */
/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').EvmErc4337WalletConfig} EvmErc4337WalletConfig */
/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').EvmErc4337WalletPaymasterTokenConfig} EvmErc4337WalletPaymasterTokenConfig */
/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').EvmErc4337WalletSponsorshipPolicyConfig} EvmErc4337WalletSponsorshipPolicyConfig */
/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').TypedData} TypedData */
/** @typedef {import('./wallet-account-read-only-evm-erc-4337.js').EvmErc4337WalletNativeCoinsConfig} EvmErc4337WalletNativeCoinsConfig */

/**
 * The options of a token approval, extended with the optional UserOperationV7 gas overrides.
 *
 * @typedef {ApproveOptions & EvmErc4337GasOverrides} EvmErc4337ApproveOptions
 */

/**
 * @typedef {Object} EvmErc4337SafeOptions
 * @property {string} [safeAddress] - The address of an existing safe to operate, instead of the safe predicted from the signer's address (e.g. after the safe's owner was changed). Unless it is the signer's own predicted safe, it must be a deployed safe that counts the signer among its owners; this is checked on the first operation that signs or sends.
 */

const SAFE_ABI = ['function isOwner(address owner) view returns (bool)']

const QUOTE_MAX_AGE_MS = 2 * 60 * 1_000

const EXECUTE_USER_OP_IFACE = new Interface([
  'function executeUserOp(address to, uint256 value, bytes data, uint8 operation)',
  'function executeUserOpWithErrorString(address to, uint256 value, bytes data, uint8 operation)'
])
const MULTISEND_IFACE = new Interface(['function multiSend(bytes transactions)'])
const ERC20_APPROVE_IFACE = new Interface(['function approve(address spender, uint256 amount)'])
const MULTISEND_SELECTOR = '0x8d80ff0a'
const ERC20_APPROVE_SELECTOR = '0x095ea7b3'
const ERC20_APPROVE_DATA_LENGTH = 68
const MULTISEND_HEADER_LENGTH = 85

const NONCE_KEY_SHIFT = 64n

const MAX_UINT192 = (1n << 192n) - 1n

const USDT_MAINNET_ADDRESS = '0xdAC17F958D2ee523a2206206994597C13D831ec7'

const BIP_44_ETH_DERIVATION_PATH_PREFIX = "m/44'/60'"

const DEFAULT_ACCOUNT_PATH = "0'/0/0"

/** @implements {IWalletAccount<UserOperationV7>} */
export default class WalletAccountEvmErc4337 extends WalletAccountReadOnlyEvmErc4337 {
  /**
   * Creates a new evm [erc-4337](https://www.erc4337.io/docs) wallet account from a BIP-39 seed.
   *
   * @overload
   * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
   * @param {string} path - The BIP-44 derivation path, relative to "m/44'/60'" (e.g. "0'/0/0").
   * @param {EvmErc4337WalletConfig & EvmErc4337SafeOptions} config - The configuration object.
   * @throws {ValueError} If the given seed phrase is invalid.
   * @throws {ValueError} If `config.safeAddress` is set and is not a well-formed evm address.
   */

  /**
   * Creates a new evm [erc-4337](https://www.erc4337.io/docs) wallet account from a BIP-39 seed at path m/44'/60'/0'/0/0.
   *
   * @overload
   * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
   * @param {EvmErc4337WalletConfig & EvmErc4337SafeOptions} config - The configuration object.
   * @throws {ValueError} If the given seed phrase is invalid.
   * @throws {ValueError} If `config.safeAddress` is set and is not a well-formed evm address.
   */

  /**
   * Creates a new evm [erc-4337](https://www.erc4337.io/docs) wallet account using a signer as the safe's owner.
   *
   * The signer is wiped on {@link dispose} only if `shouldWipeSignerOnDisposal` is set. Unless `safeAddress` is set,
   * the safe's address is predicted from the signer's address on the first call to {@link getAddress}.
   *
   * @overload
   * @param {ISignerEvm} signer - A signer implementing the EVM signer interface.
   * @param {EvmErc4337WalletConfig & SignerOptions & EvmErc4337SafeOptions} config - The configuration object.
   * @throws {ValueError} If `config.safeAddress` is set and is not a well-formed evm address.
   */

  constructor (seedOrSigner, pathOrConfig, config) {
    const isSeed = typeof seedOrSigner === 'string' || seedOrSigner instanceof Uint8Array
    const hasPath = typeof pathOrConfig === 'string'
    const [signer, configuration] = isSeed
      ? [
          new SeedSignerEvm(seedOrSigner, `${BIP_44_ETH_DERIVATION_PATH_PREFIX}/${hasPath ? pathOrConfig : DEFAULT_ACCOUNT_PATH}`),
          hasPath ? config : pathOrConfig
        ]
      : [seedOrSigner, pathOrConfig]

    let pinnedSafeAddress

    try {
      const safeAddress = configuration?.safeAddress

      if (safeAddress !== undefined && safeAddress !== null) {
        if (!isAddress(safeAddress)) {
          throw new ValueError(`Invalid safe address: '${safeAddress}'.`)
        }

        pinnedSafeAddress = getAddress(safeAddress)
      }

      super(undefined, configuration)
    } catch (error) {
      if (isSeed) signer.dispose()

      throw error
    }

    /**
     * The evm erc-4337 wallet account configuration.
     *
     * @protected
     * @type {EvmErc4337WalletConfig}
     */
    this._config = configuration

    /**
     * If true, disposes the signer on calls to the 'dispose' method.
     *
     * @protected
     * @type {boolean}
     */
    this._shouldWipeSignerOnDisposal = isSeed || Boolean(configuration.shouldWipeSignerOnDisposal)

    /** @private */
    this._signer = signer

    /**
     * The safe address given in the configuration, or `undefined` if the safe is predicted from the signer.
     *
     * @private
     * @type {string | undefined}
     */
    this._pinnedSafeAddress = pinnedSafeAddress

    /** @private */
    this._safeAddress = pinnedSafeAddress

    /**
     * True once the pinned safe has been checked against the signer.
     *
     * @private
     * @type {boolean}
     */
    this._pinnedSafeChecked = false

    /**
     * Cached quotes from fee estimations, keyed by serialized transaction and paymaster configuration.
     *
     * @private
     * @type {Map<string, TransactionQuote>}
     */
    this._quoteCache = new Map()

    /** @private */
    this._disposed = false
  }

  /**
   * True once this account's own {@link dispose} method has been called.
   *
   * This reflects the account's lifecycle only. A caller-supplied signer disposed externally
   * does not flip this flag -- the account is still considered alive until it is disposed itself,
   * even though its signer-dependent methods will throw a {@link DisposalError} (propagated from
   * the disposed signer) in the meantime.
   *
   * @type {boolean}
   */
  get disposed () {
    return this._disposed
  }

  /**
   * Creates a read-only account for a safe whose address is already known. Not supported on the writable
   * account: a safe address cannot produce a signer. Use {@link WalletAccountReadOnlyEvmErc4337.fromSafeAddress}.
   *
   * @param {string} safeAddress - The safe's evm address.
   * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee' | 'transactionMaxFee'>} config - The configuration object.
   * @throws {UnsupportedOperationError} Always; a writable account cannot be created from a safe address.
   * @returns {never}
   */
  static fromSafeAddress (safeAddress, config) {
    throw new UnsupportedOperationError('fromSafeAddress(safeAddress, config)')
  }

  /**
   * Creates a new evm [erc-4337](https://www.erc4337.io/docs) wallet account whose safe owner is a raw private key.
   *
   * The account owns the key and wipes it on {@link dispose}.
   *
   * @param {string | Uint8Array} privateKey - The raw private key (hex string with or without 0x, or 32 bytes).
   * @param {EvmErc4337WalletConfig & EvmErc4337SafeOptions} config - The configuration object.
   * @throws {ValueError} If `config.safeAddress` is set and is not a well-formed evm address.
   * @returns {WalletAccountEvmErc4337} The wallet account.
   */
  static fromPrivateKey (privateKey, config) {
    const signer = new PrivateKeySignerEvm(privateKey)

    try {
      return new WalletAccountEvmErc4337(signer, { ...config, shouldWipeSignerOnDisposal: true })
    } catch (error) {
      signer.dispose()

      throw error
    }
  }

  /**
   * The derivation path of this account (see [BIP-44](https://github.com/bitcoin/bips/blob/master/bip-0044.mediawiki)),
   * or null if the account's signer is not bound to a BIP-44 position (e.g. private-key signers).
   *
   * @type {string | null}
   */
  get path () {
    return this._signer.path
  }

  /**
   * The account's key pair.
   *
   * The uint8 arrays are bound to the wallet account, so any external change will reflect to the internal representation. For this reason,
   * it's strongly recommended to treat the key pair as a read-only view of the keys. While it's still technically possible to alter their
   * content, client code should never do so.
   *
   * @type {KeyPair | null}
   */
  get keyPair () {
    return this._signer.keyPair
  }

  /**
   * Returns the account's address: the `safeAddress` given in the configuration if set, otherwise the safe's
   * address predicted from the signer's address.
   *
   * @returns {Promise<string>} The account's address.
   * @throws {ValueError} If the signer's address is not a well-formed evm address.
   */
  async getAddress () {
    this._safeAddress ??= WalletAccountReadOnlyEvmErc4337.predictSafeAddress(await this._signer.getAddress(), this._config)

    return this._safeAddress
  }

  /**
   * Signs a message as the safe (ERC-1271 / SafeMessage), so the safe's `isValidSignature` accepts it.
   *
   * While the safe is not deployed, the signature is wrapped in an [ERC-6492](https://eips.ethereum.org/EIPS/eip-6492)
   * signature, so that verifiers can simulate the safe's deployment to check it. Use
   * {@link WalletAccountReadOnlyEvmErc4337.unwrapErc6492Signature} to get the ERC-1271 signature it wraps.
   *
   * @param {string} message - The message to sign.
   * @returns {Promise<string>} The message's signature.
   * @throws {ConfigurationError} If `safeAddress` is set and the signer cannot operate that safe.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   */
  async sign (message) {
    this._guardDisposed()

    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to sign messages.')
    }

    await this._checkPinnedSafe()

    return await this._signSafeMessage(hashMessage(message))
  }

  /**
   * Signs typed data according to EIP-712 as the safe (ERC-1271 / SafeMessage), so the safe's `isValidSignature` accepts it.
   *
   * While the safe is not deployed, the signature is wrapped in an [ERC-6492](https://eips.ethereum.org/EIPS/eip-6492)
   * signature, so that verifiers can simulate the safe's deployment to check it. Use
   * {@link WalletAccountReadOnlyEvmErc4337.unwrapErc6492Signature} to get the ERC-1271 signature it wraps.
   *
   * @param {TypedData} typedData - The typed data to sign.
   * @returns {Promise<string>} The typed data signature.
   * @throws {ConfigurationError} If `safeAddress` is set and the signer cannot operate that safe.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   */
  async signTypedData ({ domain, types, message }) {
    this._guardDisposed()

    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to sign typed data.')
    }

    await this._checkPinnedSafe()

    return await this._signSafeMessage(TypedDataEncoder.hash(domain, types, message))
  }

  /**
   * Signs a user operation built from the given transaction.
   *
   * If the transaction is not sponsored, it also estimates the transaction's costs and checks them against the transaction max. fee option: the one `config` sets, otherwise the account's.
   *
   * @param {EvmErc4337Transaction} tx - The transaction to include in the user operation.
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} [config] - If set, overrides the given configuration options.
   * @returns {Promise<UserOperationV7>} The signed user operation.
   * @throws {ConfigurationError} If the override `config` is invalid or has missing required fields.
   * @throws {ConfigurationError} If `safeAddress` is set and the signer cannot operate that safe.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
   * @throws {MaximumFeeExceededError} If the transaction is not sponsored, and the transaction's cost surpasses the transaction max. fee option.
   * @throws {ValueError} If the account configuration sets `transactionMaxFee` and `config` switches to another payment mode or paymaster token without setting its own.
   * @throws {TransactionError} If the paymaster reports AA50 (the account cannot repay the paymaster).
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   */
  async signTransaction (tx, config) {
    this._guardDisposed()

    const mergedConfig = { ...this._config, ...config }

    if (config) {
      this._validateConfig(mergedConfig)
    }

    const transactionMaxFee = this._getMaxFee(config, 'transactionMaxFee')

    await this._checkPinnedSafe()

    const prepared = await this._prepareForSend(tx, [tx], mergedConfig)

    const fee = prepared.fee

    if (transactionMaxFee !== undefined && fee > transactionMaxFee) {
      throw new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.')
    }

    const { userOp } = await this._signUserOperation([tx], { config: mergedConfig, cachedBuild: prepared })

    this._quoteCache.clear()

    return userOp
  }

  /**
   * Approves a specific amount of tokens to a spender.
   *
   * @param {EvmErc4337ApproveOptions} options - The approve options, including any UserOperationV7 gas/fee overrides to apply to the underlying transaction.
   * @returns {Promise<TransactionResult>} - The transaction's result. Its `fee` is an upper bound (the quoted cost plus a 20% tolerance), not the cost paid.
   * @throws {ProviderRequiredError} - If the wallet is not connected to a provider.
   * @throws {ValueError} - If trying to approve usdts on ethereum with allowance not equal to zero (due to the usdt allowance reset requirement).
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   */
  async approve (options) {
    this._guardDisposed()

    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to approve funds.')
    }

    const { token, spender, amount } = options
    const chainId = await this._getChainId()

    if (chainId === 1n && token.toLowerCase() === USDT_MAINNET_ADDRESS.toLowerCase()) {
      const currentAllowance = await this.getAllowance(token, spender)
      if (currentAllowance > 0n && BigInt(amount) > 0n) {
        throw new ValueError(
          'USDT requires the current allowance to be reset to 0 before setting a new non-zero value. Please send an "approve" transaction with an amount of 0 first.'
        )
      }
    }

    const abi = ['function approve(address spender, uint256 amount) returns (bool)']

    // No runner needed - only encoding calldata for the UserOperation.
    const contract = new Contract(token, abi)

    const tx = {
      to: token,
      value: 0,
      data: contract.interface.encodeFunctionData('approve', [spender, amount]),
      ...WalletAccountReadOnlyEvmErc4337._extractGasOverrides(options)
    }

    return await this.sendTransaction(tx)
  }

  /**
   * Quotes the costs of a send transaction operation.
   *
   * The result is cached internally for up to 2 minutes. A subsequent `sendTransaction` with the
   * same transaction and paymaster configuration reuses the cached operation — skipping the
   * gas-estimation and paymaster round-trips — after a lightweight on-chain nonce check, re-quoting
   * only if the nonce has moved.
   *
   * In a batched call (`tx` passed as `[tx1, tx2, ...]`), only the gas overrides on `tx1` are
   * honored — a UserOperation has a single set of gas fields regardless of how many calls it batches.
   *
   * An already-signed UserOperation (as returned by `signTransaction`) may also be passed; in that case
   * its fee is derived from the signed operation itself (the approved paymaster-token amount in
   * token-paymaster mode, `0n` when sponsored, or the native gas ceiling otherwise). Pass the same
   * `config` used to sign it.
   *
   * @param {EvmErc4337Transaction | EvmErc4337Transaction[] | UserOperationV7} tx - The transaction, an array of multiple transactions to send in batch, or an already-signed UserOperation.
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} [config] - If set, overrides the given configuration options.
   * @returns {Promise<Omit<TransactionResult, 'hash'>>} The transaction's quotes. Its `fee` is an upper bound (the quoted cost plus a 20% tolerance), not the cost paid.
   * @throws {ConfigurationError} If the override `config` is invalid or has missing required fields.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {TransactionError} If the paymaster reports AA50 (the account cannot repay the paymaster).
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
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

    if (WalletAccountEvmErc4337._isSignedUserOperation(tx)) {
      return { fee: WalletAccountEvmErc4337._getSignedUserOperationFee(tx, mergedConfig) }
    }

    const txKey = WalletAccountEvmErc4337._getTxKey(tx, mergedConfig)

    if (mergedConfig.isSponsored) {
      this._quoteCache.set(txKey, { fee: 0n, createdAt: Date.now() })
      return { fee: 0n }
    }

    const gasCostResult = await this._getUserOperationGasCost([tx].flat(), mergedConfig)

    const fee = BigInt(gasCostResult.fee) * FEE_TOLERANCE_COEFFICIENT / 100n

    this._quoteCache.set(txKey, {
      fee,
      createdAt: Date.now(),
      userOp: gasCostResult.userOp,
      smartAccount: gasCostResult.smartAccount,
      chainId: gasCostResult.chainId
    })

    return { fee }
  }

  /**
   * Sends a transaction.
   *
   * In a batched call (`tx` passed as `[tx1, tx2, ...]`), only the gas overrides on `tx1` are
   * honored — a UserOperation has a single set of gas fields regardless of how many calls it batches.
   *
   * If the transaction is not sponsored, it also estimates the transaction's costs and checks them against the transaction max. fee option: the one `config` sets, otherwise the account's.
   *
   * An already-signed UserOperation (as returned by `signTransaction`) may also be passed; in that case it is
   * broadcast directly to the bundler, reusing the nonce baked in at sign time. The max-fee check is skipped
   * (it was already enforced during `signTransaction`).
   *
   * @param {EvmErc4337Transaction | EvmErc4337Transaction[] | UserOperationV7} tx -  The transaction, an array of multiple transactions to send in batch, or an already-signed UserOperation.
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} [config] - If set, overrides the given configuration options.
   * @returns {Promise<TransactionResult>} The transaction's result. Its `fee` is an upper bound (the quoted cost plus a 20% tolerance), not the cost paid.
   * @throws {ConfigurationError} If the override `config` is invalid or has missing required fields.
   * @throws {ConfigurationError} If `safeAddress` is set and the signer cannot operate that safe.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
   * @throws {MaximumFeeExceededError} If the transaction is not sponsored, and the transaction's cost surpasses the transaction max. fee option.
   * @throws {ValueError} If the account configuration sets `transactionMaxFee` and `config` switches to another payment mode or paymaster token without setting its own.
   * @throws {ValueError} If `nonceKey` is a bigint outside the uint192 range (0 to 2^192 - 1).
   * @throws {TransactionError} If the paymaster reports AA50 (the account cannot repay the paymaster).
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   */
  async sendTransaction (tx, config) {
    this._guardDisposed()

    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to send transactions.')
    }

    const mergedConfig = { ...this._config, ...config }

    if (config) {
      this._validateConfig(mergedConfig)
    }

    await this._checkPinnedSafe()

    if (WalletAccountEvmErc4337._isSignedUserOperation(tx)) {
      const fee = WalletAccountEvmErc4337._getSignedUserOperationFee(tx, mergedConfig)

      const hash = await this._broadcastSignedUserOperation(tx)

      return { hash, fee }
    }

    const transactionMaxFee = this._getMaxFee(config, 'transactionMaxFee')

    const txs = [tx].flat()
    const prepared = await this._prepareForSend(tx, txs, mergedConfig)

    if (transactionMaxFee !== undefined && prepared.fee > transactionMaxFee) {
      throw new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.')
    }

    const hash = await this._sendUserOperation(txs, { config: mergedConfig, cachedBuild: prepared })
    return { hash, fee: prepared.fee }
  }

  /**
   * Transfers a token to another address.
   *
   * If the transaction is not sponsored, it also estimates the transfer's costs and checks them against the transfer max. fee option: the one `config` sets, otherwise the account's.
   *
   * @param {EvmErc4337TransferOptions} options - The transfer's options, including any UserOperationV7 gas/fee overrides to apply to the underlying transaction.
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} [config] - If set, overrides the given configuration options.
   * @returns {Promise<TransferResult>} The transfer's result. Its `fee` is an upper bound (the quoted cost plus a 20% tolerance), not the cost paid.
   * @throws {ConfigurationError} If the override `config` is invalid or has missing required fields.
   * @throws {ConfigurationError} If `safeAddress` is set and the signer cannot operate that safe.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
   * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
   * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
   * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
   * @throws {MaximumFeeExceededError} If the transaction is not sponsored, and the transfer's cost surpasses the transfer max. fee option.
   * @throws {ValueError} If the account configuration sets `transferMaxFee` and `config` switches to another payment mode or paymaster token without setting its own.
   * @throws {ValueError} If `nonceKey` is a bigint outside the uint192 range (0 to 2^192 - 1).
   * @throws {TransactionError} If the paymaster reports AA50 (the account cannot repay the paymaster).
   * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
   */
  async transfer (options, config) {
    this._guardDisposed()

    if (!this._provider) {
      throw new ProviderRequiredError('The wallet must be connected to a provider to transfer tokens.')
    }

    const mergedConfig = { ...this._config, ...config }

    if (config) {
      this._validateConfig(mergedConfig)
    }

    const transferMaxFee = this._getMaxFee(config, 'transferMaxFee')

    await this._checkPinnedSafe()

    const tx = await WalletAccountReadOnlyEvmErc4337._getTransferTransaction(options)

    const txs = [tx]
    const prepared = await this._prepareForSend(tx, txs, mergedConfig)

    if (transferMaxFee !== undefined && prepared.fee > transferMaxFee) {
      throw new MaximumFeeExceededError('Exceeded maximum fee cost for transfer operation.')
    }

    const hash = await this._sendUserOperation(txs, { config: mergedConfig, cachedBuild: prepared })
    return { hash, fee: prepared.fee }
  }

  /**
   * Returns a read-only copy of the account.
   *
   * @returns {Promise<WalletAccountReadOnlyEvmErc4337>} The read-only account.
   */
  async toReadOnlyAccount () {
    const { safeAddress, ...config } = this._config
    const ownerAddress = await this._getOwnerAddress()

    if (this._pinnedSafeAddress !== undefined &&
      this._pinnedSafeAddress !== WalletAccountReadOnlyEvmErc4337.predictSafeAddress(ownerAddress, config)) {
      return WalletAccountReadOnlyEvmErc4337.fromSafeAddress(this._pinnedSafeAddress, config)
    }

    return new WalletAccountReadOnlyEvmErc4337(ownerAddress, config)
  }

  /**
   * Signs a hash as the safe (ERC-1271 / SafeMessage). While the safe is not deployed, wraps the signature in an
   * ERC-6492 signature that deploys the safe predicted from the signer's address.
   *
   * @private
   * @param {string} hash - The hash of the message or typed data (EIP-191 / EIP-712).
   * @returns {Promise<string>} The signature.
   */
  async _signSafeMessage (hash) {
    const isDeployed = await this._isSafeDeployed()

    const signature = await this._signer.signTypedData(await this._getSafeMessageTypedData(hash))

    if (isDeployed) {
      return signature
    }

    const overrides = WalletAccountReadOnlyEvmErc4337._getInitCodeOverrides(this._config)
    const [factory, factoryData] = SafeAccount030.createFactoryAddressAndData([await this._getOwnerAddress()], overrides)

    return WalletAccountReadOnlyEvmErc4337._wrapErc6492Signature(factory, factoryData, signature)
  }

  /**
   * Returns the safe owner's address, as given by the signer.
   *
   * @protected
   * @returns {Promise<string>} The owner's address.
   */
  async _getOwnerAddress () {
    return await this._signer.getAddress()
  }

  /**
   * Checks that the signer can operate the safe pinned through `safeAddress`. Nothing to check if no safe is pinned or
   * if it is the signer's own predicted safe; otherwise, it must be a deployed safe that counts the signer among its
   * owners. A successful check is cached.
   *
   * @private
   * @throws {ConfigurationError} If the signer cannot operate the pinned safe.
   * @returns {Promise<void>}
   */
  async _checkPinnedSafe () {
    if (this._pinnedSafeAddress === undefined || this._pinnedSafeChecked) return

    const safeAddress = this._pinnedSafeAddress
    const ownerAddress = await this._getOwnerAddress()

    if (safeAddress !== WalletAccountReadOnlyEvmErc4337.predictSafeAddress(ownerAddress, this._config)) {
      const safe = new Contract(safeAddress, SAFE_ABI, this._provider)

      // No code at the address (undeployed safe, eoa) returns no data; a non-safe contract reverts.
      const isOwner = await safe.isOwner(ownerAddress).catch((error) => {
        if (WalletAccountReadOnlyEvmErc4337._isRejectedCallError(error)) return false

        throw error
      })

      if (!isOwner) {
        throw new ConfigurationError(`The signer '${ownerAddress}' is not an owner of a safe deployed at '${safeAddress}'.`)
      }
    }

    this._pinnedSafeChecked = true
  }

  /**
   * Disposes the wallet account. The signer's private key is erased only if the account owns the signer (created from a
   * seed or private key, or with `shouldWipeSignerOnDisposal`); otherwise a signer you supplied is left untouched.
   */
  dispose () {
    if (this._disposed) return

    if (this._shouldWipeSignerOnDisposal) {
      this._signer.dispose()
    }

    this._disposed = true
  }

  /** @private */
  _guardDisposed () {
    if (this.disposed) {
      throw new DisposalError('The account has been disposed.')
    }
  }

  /** @private */
  async _prepareForSend (tx, txs, config) {
    const nonce = await this._resolveNonce(config)

    if (nonce === undefined) {
      const cached = this._consumeCachedQuote(tx, config)
      if (cached?.userOp) {
        const onChainNonce = await fetchAccountNonce(this._eip1193Provider, cached.smartAccount.entrypointAddress, cached.smartAccount.accountAddress)
        if (cached.userOp.nonce === onChainNonce) {
          return cached
        }
      }
    }

    return await this._buildAtNonce(txs, nonce, config)
  }

  /** @private */
  async _buildAtNonce (txs, nonce, config) {
    const calls = WalletAccountReadOnlyEvmErc4337._toMetaTransactions(txs)
    const txOverrides = {
      ...WalletAccountReadOnlyEvmErc4337._extractGasOverrides(txs[0]),
      ...(nonce !== undefined ? { nonce } : {})
    }

    let userOp, smartAccount, chainId, tokenQuote
    try {
      ;({ userOp, smartAccount, chainId, tokenQuote } = await this._buildUserOperation(calls, config, txOverrides))
    } catch (err) {
      if (WalletAccountReadOnlyEvmErc4337._isAA50Error(err)) {
        throw new TransactionError('Not enough funds on the safe account to repay the paymaster.', {
          reason: TransactionErrorReason.INSUFFICIENT_BALANCE,
          cause: err
        })
      }
      throw err
    }

    const fee = config.isSponsored
      ? 0n
      : BigInt(tokenQuote ? tokenQuote.tokenCost : calculateUserOperationMaxGasCost(userOp)) * FEE_TOLERANCE_COEFFICIENT / 100n

    return { fee, userOp, smartAccount, chainId }
  }

  /** @private */
  async _resolveNonce (config) {
    if (config.nonceKey !== undefined && config.nonceKey !== null) {
      let key
      if (typeof config.nonceKey === 'string') {
        key = BigInt(keccak256(toUtf8Bytes(config.nonceKey))) & MAX_UINT192
      } else {
        key = BigInt(config.nonceKey)
        if (key < 0n || key > MAX_UINT192) {
          throw new ValueError('nonceKey must be within the uint192 range (0 to 2^192 - 1).')
        }
      }
      return await fetchAccountNonce(this._eip1193Provider, ENTRYPOINT_V7, await this.getAddress(), key)
    }

    if (config.parallel) {
      return BigInt(hexlify(randomBytes(24))) << NONCE_KEY_SHIFT
    }

    return undefined
  }

  /** @private */
  static _getTxKey (tx, config = {}) {
    return JSON.stringify({
      txs: [tx].flat(),
      useNativeCoins: Boolean(config.useNativeCoins),
      isSponsored: Boolean(config.isSponsored),
      paymasterUrl: config.paymasterUrl,
      paymasterHeaders: config.paymasterHeaders,
      paymasterToken: config.paymasterToken?.address?.toLowerCase(),
      paymasterAddress: config.paymasterAddress?.toLowerCase(),
      sponsorshipPolicyId: config.sponsorshipPolicyId
    }, (_, v) => typeof v === 'bigint' ? v.toString() : v)
  }

  /** @private */
  _consumeCachedQuote (tx, config) {
    const txKey = WalletAccountEvmErc4337._getTxKey(tx, config)
    const quote = this._quoteCache.get(txKey)

    if (!quote) {
      return undefined
    }

    this._quoteCache.delete(txKey)

    if (Date.now() - quote.createdAt > QUOTE_MAX_AGE_MS) {
      return undefined
    }

    return quote
  }

  /**
   * Returns the fee cap that applies to a call: the one the call's options set, otherwise the account's.
   * A cap set to `undefined` counts as not set, so it never removes the account's cap. A call that pays in
   * another payment mode or paymaster token than the account must set its own cap, since the account's is in
   * another unit.
   *
   * @private
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} [config] - The call's configuration overrides.
   * @param {'transactionMaxFee' | 'transferMaxFee'} maxFeeOption - The fee cap option.
   * @returns {number | bigint | undefined} The fee cap, or `undefined` if the call is sponsored or no cap is set.
   * @throws {ValueError} If the account sets the cap and the call pays in another unit without setting its own.
   */
  _getMaxFee (config = {}, maxFeeOption) {
    const mergedConfig = { ...this._config, ...config }

    const feeUnit = WalletAccountEvmErc4337._getFeeUnit

    if (feeUnit(mergedConfig) === 'sponsored') {
      return undefined
    }

    if (feeUnit(mergedConfig) === feeUnit(this._config)) {
      return config[maxFeeOption] ?? this._config[maxFeeOption]
    }

    if (config[maxFeeOption] === undefined && this._config[maxFeeOption] !== undefined) {
      throw new ValueError(`The call options change the payment mode or paymaster token, so they must also set '${maxFeeOption}' in the new unit.`)
    }

    return config[maxFeeOption]
  }

  /**
   * Returns the unit a configuration pays fees in: `'sponsored'`, `'native'`, or the paymaster token.
   *
   * @private
   * @param {Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>} config - The configuration.
   * @returns {string} The fee unit.
   */
  static _getFeeUnit (config) {
    const mode = WalletAccountReadOnlyEvmErc4337._resolvePaymasterMode(config)

    return mode === 'token' ? `token:${config.paymasterToken.address.toLowerCase()}` : mode
  }

  /** @private */
  async _signUserOperation (txs, { config, cachedBuild }) {
    const { userOp, smartAccount, chainId } = cachedBuild?.userOp
      ? cachedBuild
      : await this._buildUserOperation(
        WalletAccountReadOnlyEvmErc4337._toMetaTransactions(txs),
        config,
        WalletAccountReadOnlyEvmErc4337._extractGasOverrides(txs[0])
      )

    const signer = {
      address: await this._getOwnerAddress(),
      signTypedData: async (typedData) => await this._signer.signTypedData(typedData)
    }
    userOp.signature = await smartAccount.signUserOperationWithSigners(
      userOp,
      [signer],
      chainId
    )

    return { userOp, smartAccount, chainId }
  }

  /** @private */
  async _sendUserOperation (txs, { config, cachedBuild }) {
    try {
      const { userOp, smartAccount } = await this._signUserOperation(txs, { config, cachedBuild })

      return await this._getBundler().sendUserOperation(userOp, smartAccount.entrypointAddress)
    } catch (err) {
      if (WalletAccountReadOnlyEvmErc4337._isAA50Error(err)) {
        throw new TransactionError('Not enough funds on the safe account to repay the paymaster.', {
          reason: TransactionErrorReason.INSUFFICIENT_BALANCE,
          cause: err
        })
      }
      throw err
    }
  }

  /**
   * Broadcasts an already-signed UserOperation directly to the bundler.
   *
   * @private
   * @param {UserOperationV7} userOp - The signed UserOperation.
   * @returns {Promise<string>} The user operation hash.
   * @throws {TransactionError} If the paymaster reports AA50 (the account cannot repay the paymaster).
   */
  async _broadcastSignedUserOperation (userOp) {
    try {
      return await this._getBundler().sendUserOperation(userOp, ENTRYPOINT_V7)
    } catch (err) {
      if (WalletAccountReadOnlyEvmErc4337._isAA50Error(err)) {
        throw new TransactionError('Not enough funds on the safe account to repay the paymaster.', {
          reason: TransactionErrorReason.INSUFFICIENT_BALANCE,
          cause: err
        })
      }
      throw err
    }
  }

  /**
   * Determines whether a value is an already-signed UserOperation (as returned by `signTransaction`)
   * rather than an unsigned {@link EvmErc4337Transaction} (or array of them).
   *
   * @private
   * @param {EvmErc4337Transaction | EvmErc4337Transaction[] | UserOperationV7} tx - The value to inspect.
   * @returns {boolean} True if the value is a signed UserOperation.
   */
  static _isSignedUserOperation (tx) {
    return !!tx.signature
  }

  /**
   * Computes the fee for an already-signed UserOperation from the operation itself:
   * - Native-coin operation (no paymaster): native gas ceiling with tolerance buffer (wei).
   * - Token-paymaster operation (paymaster set and the prepended multiSend sub-call(s)
   *   approve an ERC-20 token to `userOp.paymaster`, including the two-step
   *   `approve(paymaster, 0)` + `approve(paymaster, fee)` layout used for mainnet USDT):
   *   the approved token amount in the operation's own paymaster token (already including
   *   the tolerance buffer applied at sign time).
   * - Sponsored operation (paymaster set without a prepended paymaster approval, in sponsored
   *   mode or when no paymaster token is configured): `0n`.
   * - Fallback when a token-mode account receives a paymaster operation without a decodable
   *   approval (e.g. non-standard callData or a sponsored operation quoted without overriding
   *   `isSponsored: true`): native gas ceiling (wei).
   *
   * @private
   * @param {UserOperationV7} userOp - The signed UserOperation.
   * @param {EvmErc4337WalletConfig} [config] - The effective wallet configuration.
   * @returns {bigint} The fee, in the operation's paymaster-token units, `0n` if sponsored, or wei otherwise.
   */
  static _getSignedUserOperationFee (userOp, config) {
    if (!WalletAccountReadOnlyEvmErc4337._hasPaymaster(userOp)) {
      return BigInt(calculateUserOperationMaxGasCost(userOp)) * FEE_TOLERANCE_COEFFICIENT / 100n
    }

    const tokenFee = WalletAccountEvmErc4337._extractTokenPaymasterFee(userOp)
    if (tokenFee !== null) {
      return tokenFee
    }

    if (config?.isSponsored || !config?.paymasterToken?.address) {
      return 0n
    }

    return BigInt(calculateUserOperationMaxGasCost(userOp)) * FEE_TOLERANCE_COEFFICIENT / 100n
  }

  /**
   * Extracts the paymaster-token fee approved by the prepended sub-call(s) of a Safe
   * multiSend UserOperation, matching `SafeAccount.prependTokenPaymasterApproveToCallData`.
   *
   * Handles both the standard single-approval layout `[approve(pm, fee), ...]` and the
   * two-approval reset layout `[approve(pm, 0), approve(pm, fee), ...]` used for tokens
   * such as mainnet USDT. Inspecting only the prepended slot(s) avoids confusing a user's
   * own later ERC-20 approval to the same spender with the paymaster fee.
   *
   * @private
   * @param {UserOperationV7} userOp - The signed UserOperation.
   * @returns {bigint | null} The approved paymaster-token fee, or `null` if not present/decodable.
   */
  static _extractTokenPaymasterFee (userOp) {
    if (typeof userOp.callData !== 'string' || !userOp.callData.startsWith('0x')) {
      return null
    }

    try {
      const selector = userOp.callData.slice(0, 10)
      const decoded = EXECUTE_USER_OP_IFACE.decodeFunctionData(selector, userOp.callData)
      const { data, operation } = decoded

      if (BigInt(operation) !== 1n || !data.toLowerCase().startsWith(MULTISEND_SELECTOR)) {
        return null
      }

      const [packed] = MULTISEND_IFACE.decodeFunctionData('multiSend', data)
      const first = WalletAccountEvmErc4337._decodeMultiSendApprove(packed, 0, userOp.paymaster)
      if (!first) {
        return null
      }

      if (first.amount > 0n) {
        return first.amount
      }

      // Mainnet USDT and similar tokens prepend approve(paymaster, 0) before approve(paymaster, fee).
      const second = WalletAccountEvmErc4337._decodeMultiSendApprove(packed, first.nextOffset, userOp.paymaster)
      if (second && second.amount > 0n && second.token.toLowerCase() === first.token.toLowerCase()) {
        return second.amount
      }

      return null
    } catch {
      return null
    }
  }

  /**
   * Decodes a single packed Safe MultiSend entry at `offset` if and only if it is a
   * zero-value CALL to an ERC-20 `approve(expectedSpender, amount)` function.
   *
   * @private
   * @param {string} packed - Hex-encoded packed MultiSend payload.
   * @param {number} offset - Byte offset of the entry within `packed`.
   * @param {string} expectedSpender - Expected spender address (`userOp.paymaster`).
   * @returns {{ token: string, amount: bigint, nextOffset: number } | null} Decoded approval entry, or `null`.
   */
  static _decodeMultiSendApprove (packed, offset, expectedSpender) {
    const packedLen = dataLength(packed)
    const entryEnd = offset + MULTISEND_HEADER_LENGTH + ERC20_APPROVE_DATA_LENGTH
    if (packedLen < entryEnd) {
      return null
    }

    const subOp = parseInt(dataSlice(packed, offset, offset + 1), 16)
    const subTo = dataSlice(packed, offset + 1, offset + 21)
    const subValue = BigInt(dataSlice(packed, offset + 21, offset + 53))
    const subDataLen = BigInt(dataSlice(packed, offset + 53, offset + MULTISEND_HEADER_LENGTH))

    if (subOp !== 0 || subValue !== 0n || subDataLen !== BigInt(ERC20_APPROVE_DATA_LENGTH)) {
      return null
    }

    const subData = dataSlice(packed, offset + MULTISEND_HEADER_LENGTH, entryEnd)
    if (!subData.toLowerCase().startsWith(ERC20_APPROVE_SELECTOR)) {
      return null
    }

    const [spender, amount] = ERC20_APPROVE_IFACE.decodeFunctionData('approve', subData)
    if (spender.toLowerCase() !== expectedSpender.toLowerCase()) {
      return null
    }

    return { token: subTo, amount: BigInt(amount), nextOffset: entryEnd }
  }
}
