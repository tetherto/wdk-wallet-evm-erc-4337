export const SALT_NONCE: "0x69b348339eea4ed93f9d11931c3b894c8f9d8c7663a053024b11cb7eb4e5a1f6";
export const FEE_TOLERANCE_COEFFICIENT: 120n;
export default class WalletAccountReadOnlyEvmErc4337 extends WalletAccountReadOnly {
    /**
     * Predicts the address of a safe account.
     *
     * @param {string} owner - The safe owner's address.
     * @param {Pick<EvmErc4337WalletConfig, 'safeModulesVersion' | 'onChainIdentifier'>} config - The safe configuration.
     * @throws {ValueError} If `owner` is not a well-formed evm address.
     * @returns {string} The Safe address.
     */
    static predictSafeAddress(owner: string, config: Pick<EvmErc4337WalletConfig, "safeModulesVersion" | "onChainIdentifier">): string;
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
    static fromSafeAddress(safeAddress: string, config: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">): WalletAccountReadOnlyEvmErc4337;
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
    static unwrapErc6492Signature(signature: string): string;
    /**
     * Builds the init code overrides from the wallet configuration.
     *
     * @protected
     * @param {Pick<EvmErc4337WalletConfig, 'safeModulesVersion' | 'onChainIdentifier'>} config - The wallet configuration fields used for init code generation.
     * @returns {InitCodeOverrides} The init code overrides for SafeAccount creation.
     */
    protected static _getInitCodeOverrides(config: Pick<EvmErc4337WalletConfig, "safeModulesVersion" | "onChainIdentifier">): import('abstractionkit').InitCodeOverrides;
    /**
     * Creates a new read-only evm [erc-4337](https://www.erc4337.io/docs) wallet account.
     *
     * `address` is the safe owner's address; the account's own address is the counterfactual safe address derived
     * from it. To read a safe whose address is already known, use {@link fromSafeAddress}.
     *
     * @param {string} address - The safe owner's evm address.
     * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>} config - The configuration object.
     * @throws {ValueError} If `address` is not a well-formed evm address.
     * @throws {ValueError} If the `provider` option is set to an empty array.
     * @throws {ConfigurationError} If `config.safeModulesVersion` is not in the supported set.
     */
    constructor(address: string, config: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">);
    /**
     * The read-only evm erc-4337 wallet account configuration.
     *
     * @protected
     * @type {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>}
     */
    protected _config: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">;
    /**
     * The shared ethers provider used to interact with the blockchain. A single instance is
     * built here (or reused from the manager) and passed to every nested `WalletAccountReadOnlyEvm`
     * so accounts do not open their own connection.
     *
     * @protected
     * @type {Provider}
     */
    protected _provider: Provider;
    /**
     * An EIP-1193 adapter over {@link _provider}, built once and used only where abstractionkit
     * (Safe4337Pack) requires the EIP-1193 interface. Reuses the same underlying connection.
     *
     * @protected
     * @type {Eip1193Provider | null}
     */
    protected _eip1193Provider: Eip1193Provider | null;
    /**
     * Cached AbstractionKit bundler.
     *
     * @protected
     * @type {Bundler | undefined}
     */
    protected _bundler: Bundler | undefined;
    /**
     * The chain id.
     *
     * @protected
     * @type {bigint | undefined}
     */
    protected _chainId: bigint | undefined;
    /**
     * The safe owner's address, or `undefined` when the account was created from a safe address.
     *
     * @protected
     * @type {string | undefined}
     */
    protected _ownerAccountAddress: string | undefined;
    /**
     * Returns the account's eth balance.
     *
     * @returns {Promise<bigint>} The eth balance (in weis).
     */
    getBalance(): Promise<bigint>;
    /**
     * Returns the account balance for a specific token.
     *
     * @param {string} tokenAddress - The smart contract address of the token.
     * @returns {Promise<bigint>} The token balance (in base unit).
     */
    getTokenBalance(tokenAddress: string): Promise<bigint>;
    /**
     * Returns the account balances for multiple tokens.
     *
     * @param {string[]} tokenAddresses - The smart contract addresses of the tokens.
     * @returns {Promise<Record<string, bigint>>} A mapping of token addresses to their balances (in base units).
     */
    getTokenBalances(tokenAddresses: string[]): Promise<Record<string, bigint>>;
    /**
     * Returns the account's balance for the paymaster token provided in the wallet account configuration.
     *
     * @returns {Promise<bigint>} The paymaster token balance (in base unit).
     * @throws {ConfigurationError} If no paymaster token is configured (sponsored or native-coins mode).
     */
    getPaymasterTokenBalance(): Promise<bigint>;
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
    quoteSendTransaction(tx: EvmErc4337Transaction | EvmErc4337Transaction[], config?: Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>): Promise<Omit<TransactionResult, "hash">>;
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
    quoteTransfer(options: EvmErc4337TransferOptions, config?: Partial<EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig>): Promise<Omit<TransferResult, "hash">>;
    /**
     * Returns a transaction's receipt.
     *
     * @deprecated Use {@link getTransaction} instead, which returns a normalized, finality-based receipt. The raw ethers receipt and the user operation receipt remain available on its `receipt` and `userOperationReceipt` properties.
     * @param {string} hash - The user operation hash.
     * @returns {Promise<EvmTransactionReceipt | null>} – The receipt, or null if the transaction has not been included in a block yet.
     */
    getTransactionReceipt(hash: string): Promise<EvmTransactionReceipt | null>;
    /**
     * Returns a normalized, finality-based receipt for a user operation. Finality and confirmations come from the bundling transaction; `success` and `fee` come from the user operation: from its receipt, else from its `UserOperationEvent` in the bundling transaction. They are left unset if neither is available.
     *
     * @param {string} hash - The user operation hash.
     * @returns {Promise<TransactionReceipt & EvmErc4337TransactionDetails>} The normalized receipt.
     * @throws {ValueError} If the hash is not a valid user operation hash.
     * @throws {NoSuchElementError} If no user operation has been found for the given hash.
     */
    getTransaction(hash: string): Promise<TransactionReceipt & EvmErc4337TransactionDetails>;
    /**
     * Blocks until a user operation reaches a terminal state (the requested finality target or `dropped`), or times out.
     *
     * @param {string} hash - The user operation hash.
     * @param {WaitForTransactionOptions} [options] - The wait options.
     * @returns {Promise<TransactionReceipt & EvmErc4337TransactionDetails>} The terminal receipt: the finality target reached (inspect `success` to tell success from revert; if it is not set, the outcome is unknown), or `dropped`.
     * @throws {TimeoutError} If the target is not reached before the timeout.
     */
    waitForTransaction(hash: string, options?: WaitForTransactionOptions): Promise<TransactionReceipt & EvmErc4337TransactionDetails>;
    /**
     * Overrides the base default to allow for slower ERC-4337 bundling, inclusion, and confirmation.
     *
     * @type {number}
     */
    get defaultWaitTimeout(): number;
    /**
     * Returns a user operation's receipt.
     *
     * @param {string} hash - The user operation hash.
     * @returns {Promise<UserOperationReceipt | null>} – The receipt, or null if the user operation has not been included in a block yet.
     */
    getUserOperationReceipt(hash: string): Promise<UserOperationReceipt | null>;
    /**
     * Returns the current allowance for the given token and spender.
     *
     * @param {string} token - The token's address.
     * @param {string} spender - The spender's address.
     * @returns {Promise<bigint>} The allowance.
     */
    getAllowance(token: string, spender: string): Promise<bigint>;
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
     * @returns {Promise<boolean>} True if the signature is valid.
     * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
     */
    verify(message: string, signature: string): Promise<boolean>;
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
     * @returns {Promise<boolean>} True if the signature is valid.
     * @throws {ProviderRequiredError} If the wallet is not connected to a provider.
     */
    verifyTypedData(typedData: TypedData, signature: string): Promise<boolean>;
    /**
     * Validates the configuration to ensure all required fields are present.
     *
     * @protected
     * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>} config - The configuration to validate.
     * @throws {ConfigurationError} If the configuration is invalid or has missing required fields.
     * @returns {void}
     */
    protected _validateConfig(config: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">): void;
    /**
     * Builds a safe account instance for the current owner.
     *
     * @protected
     * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>} [config] - The wallet configuration. Defaults to the instance configuration.
     * @throws {ConfigurationError} If the account was created from a safe address that is not deployed.
     * @returns {Promise<SafeAccountV0_3_0>} The safe account instance.
     */
    protected _getSmartAccount(config?: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">): Promise<import('abstractionkit').SafeAccountV0_3_0>;
    /**
     * Wraps a hash in the safe's SafeMessage EIP-712 typed data, which is what the safe's ERC-1271
     * `isValidSignature` expects its owners to have signed.
     *
     * @protected
     * @param {string} hash - The hash of the message or typed data (EIP-191 / EIP-712).
     * @returns {Promise<TypedData>} The SafeMessage typed data.
     */
    protected _getSafeMessageTypedData(hash: string): Promise<TypedData>;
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
    protected _verifySafeMessage(hash: string, signature: string, methodName: string): Promise<boolean>;
    /**
     * Returns whether a contract call error means the contract rejected the call (revert, bad input or output),
     * rather than the call failing (e.g. a network error). ethers reports any EIP-1193 `eth_call` error as a CALL_EXCEPTION.
     *
     * @protected
     * @param {unknown} error - The error.
     * @returns {boolean} True if the contract rejected the call.
     */
    protected static _isRejectedCallError(error: unknown): boolean;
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
    protected static _wrapErc6492Signature(factory: string, factoryData: string, signature: string): string;
    /**
     * Returns whether the safe is deployed. A safe cannot be undeployed, so a positive result is cached.
     *
     * @protected
     * @returns {Promise<boolean>} True if the safe is deployed.
     */
    protected _isSafeDeployed(): Promise<boolean>;
    /**
     * Returns the safe owner's address.
     *
     * @protected
     * @returns {Promise<string | undefined>} The owner's address, or `undefined` if the account was created from a safe address.
     */
    protected _getOwnerAddress(): Promise<string | undefined>;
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
    protected static _rpcTarget(url: string, headers?: Record<string, string>): HttpTransport;
    /**
     * Returns an AbstractionKit Bundler for querying UserOperations.
     *
     * @protected
     * @returns {Bundler} The bundler.
     */
    protected _getBundler(): Bundler;
    /**
     * Returns the chain id.
     *
     * @protected
     * @returns {Promise<bigint>} - The chain id.
     */
    protected _getChainId(): Promise<bigint>;
    /**
     * Adapts an ethers provider (or failover aggregate) to the EIP-1193 interface required by
     * abstractionkit (Safe4337Pack). Already-EIP-1193 objects are returned as-is.
     *
     * @protected
     * @param {Provider | Eip1193Provider} provider - The ethers provider (or EIP-1193 provider) to adapt.
     * @returns {Eip1193Provider} An EIP-1193-compatible provider that reuses the given client.
     */
    protected static _asEip1193 (provider: Provider | Eip1193Provider): Eip1193Provider
    /**
     * Builds the EIP-1193 view that abstractionkit needs. A caller-supplied EIP-1193 provider is
     * reused directly; otherwise the shared ethers provider is adapted so `request` forwards to `send`.
     *
     * @protected
     * @param {Provider} provider - The shared ethers provider built from `config`.
     * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>} config - The configuration object.
     * @returns {Eip1193Provider | null} The EIP-1193 provider that reuses the given connection, or
     *   null if the account is not connected to a provider.
     */
    protected static _buildEip1193Provider (provider: Provider, config: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">): Eip1193Provider | null
    /**
     * Builds the single shared ethers provider from the configuration, reusing an already-built
     * provider as-is and delegating construction to wdk-wallet-evm.
     *
     * @protected
     * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>} [config] - The configuration object.
     * @returns {Provider} The shared provider.
     * @throws {ValueError} If the `provider` option is set to an empty array.
     */
    protected _buildProvider (config?: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">): Provider
    /** @private */
    private _getEvmReadOnlyAccount;
    /**
     * Builds a UserOperation with paymaster fields applied.
     *
     * @protected
     * @param {MetaTransaction[]} calls - The meta-transactions to include in the UserOperation.
     * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>} config - The wallet configuration.
     * @param {EvmErc4337GasOverrides & Nonce} [txOverrides] - Optional UserOperationV7 gas overrides extracted from the input transaction(s), plus an optional explicit lane `nonce`.
     * @returns {Promise<BuiltUserOperation>} The built operation, signing context, and (in token mode) the paymaster quote.
     * @throws {ConfigurationError} If the account was created from a safe address that is not deployed.
     * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
     * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
     * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
     * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
     * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
     */
    protected _buildUserOperation(calls: import('abstractionkit').MetaTransaction[], config: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">, txOverrides?: EvmErc4337GasOverrides & Nonce): Promise<BuiltUserOperation>;
    /**
     * Returns an evm transaction to execute the given token transfer, carrying any UserOperationV7
     * gas overrides set on the options.
     *
     * @protected
     * @param {EvmErc4337TransferOptions} options - The transfer's options, including any gas/fee overrides to carry onto the transaction.
     * @returns {Promise<EvmErc4337Transaction>} The ERC-20 transfer call as an evm transaction, with the options' gas overrides applied.
     */
    protected static _getTransferTransaction(options: EvmErc4337TransferOptions): Promise<EvmErc4337Transaction>;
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
    protected static _extractGasOverrides(source?: EvmErc4337GasOverrides): EvmErc4337GasOverrides;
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
     * @param {Omit<EvmErc4337WalletConfig, 'transferMaxFee'>} config - The wallet configuration to use for the build.
     * @returns {Promise<BuiltUserOperation & Omit<TransactionResult, 'hash'>>} The built operation plus its raw fee (no tolerance buffer applied).
     * @throws {TransactionError} If the token paymaster reports AA50 (account does not hold the paymaster token).
     * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide replies that it does not support `pm_supportedERC20Tokens`.
     * @throws {ConfigurationError} If, in token mode, a paymaster not recognized as Pimlico or Candide gives no positive exchange rate for the token.
     * @throws {ConfigurationError} If, in token mode, the configured `paymasterAddress` does not match the paymaster address returned by the paymaster RPC. This guards against the auto-generated ERC-20 approval targeting an unexpected paymaster contract.
     * @throws {ConfigurationError} If, in sponsored mode, the paymaster RPC returns no paymaster.
     * @throws {AbstractionKitError} If, in token mode, the paymaster's final response raises the token cost above the fee the operation approves to the paymaster.
     */
    protected _getUserOperationGasCost(txs: EvmErc4337Transaction[], config: Omit<EvmErc4337WalletConfig, "transferMaxFee" | "transactionMaxFee">): Promise<BuiltUserOperation & Omit<TransactionResult, "hash">>;
}
export type Provider = import("ethers").Provider;
export type Eip1193Provider = import("ethers").Eip1193Provider;
export type TransactionResult = import("@tetherto/wdk-wallet-evm").TransactionResult;
export type TransferOptions = import("@tetherto/wdk-wallet-evm").TransferOptions;
export type TransferResult = import("@tetherto/wdk-wallet-evm").TransferResult;
export type EvmTransactionReceipt = import("@tetherto/wdk-wallet-evm").EvmTransactionReceipt;
export type TypedData = import("@tetherto/wdk-wallet-evm").TypedData;
export type UserOperationReceipt = import('abstractionkit').UserOperationReceiptResult;
export type TransactionReceipt = import("@tetherto/wdk-wallet").TransactionReceipt;
export type WaitForTransactionOptions = import("@tetherto/wdk-wallet").WaitForTransactionOptions;
/**
 * The ERC-4337-specific fields added to a normalized transaction receipt.
 */
export type EvmErc4337TransactionDetails = {
    /**
     * - The number of confirmations (0 while pending or dropped).
     */
    confirmations: number;
    /**
     * - The native ethers receipt, or null while the user operation is pending or dropped.
     */
    receipt: EvmTransactionReceipt | null;
    /**
     * - The user operation receipt, or null while pending or unavailable.
     */
    userOperationReceipt: UserOperationReceipt | null;
};
export type EvmErc4337Transaction = {
    /**
     * - The call's recipient.
     */
    to: string;
    /**
     * - The amount of native coin to send to the recipient (in wei).
     */
    value: number | bigint;
    /**
     * - The call's data in hex format.
     */
    data?: string;
    /**
     * - If set, overrides the user operations' call gas limit.
     */
    callGasLimit?: number | bigint;
    /**
     * - If set, overrides the user operations' verification gas limit.
     */
    verificationGasLimit?: number | bigint;
    /**
     * - If set, overrides the user operations' pre-verification gas.
     */
    preVerificationGas?: number | bigint;
    /**
     * - If set, overrides the user operations' max fee per gas (EIP-1559 cap). Treated as a pair with `maxPriorityFeePerGas`: setting either disables the bundler-fetched fee fallback for both.
     */
    maxFeePerGas?: number | bigint;
    /**
     * - If set, overrides the user operations' max priority fee per gas. Treated as a pair with `maxFeePerGas`: setting either disables the bundler-fetched fee fallback for both.
     */
    maxPriorityFeePerGas?: number | bigint;
};
/**
 * Gas-related UserOperationV7 overrides. Numeric fields accept `number` or `bigint`; numbers are
 * coerced to `bigint` by `_extractGasOverrides` before the operation is built. All fields are
 * optional; absent fields fall back to the bundler-fetched gas price (fee pair) or the bundler's
 * gas estimation (gas limits).
 */
export type EvmErc4337GasOverrides = {
    /**
     * - Override for the UserOperation's call gas limit.
     */
    callGasLimit?: number | bigint;
    /**
     * - Override for the UserOperation's verification gas limit.
     */
    verificationGasLimit?: number | bigint;
    /**
     * - Override for the UserOperation's pre-verification gas.
     */
    preVerificationGas?: number | bigint;
    /**
     * - Override for the UserOperation's max fee per gas (EIP-1559 cap).
     */
    maxFeePerGas?: number | bigint;
    /**
     * - Override for the UserOperation's max priority fee per gas.
     */
    maxPriorityFeePerGas?: number | bigint;
};
/**
 * The options of a token transfer, extended with the optional UserOperationV7 gas overrides.
 */
export type EvmErc4337TransferOptions = TransferOptions & EvmErc4337GasOverrides;
/**
 * A single explicit UserOperationV7 `nonce`, combined with `EvmErc4337GasOverrides` for the build
 * step to place the operation in a specific two-dimensional nonce lane. The `nonce` is derived
 * internally from the account's `parallel`/`nonceKey` configuration, never from user-supplied
 * transaction fields.
 */
export type Nonce = {
    /**
     * - Full 256-bit UserOperation nonce (`key << 64 | sequence`) placing the op in a specific lane. Omitted for default (key-0) sends, in which case the account fetches the current on-chain nonce.
     */
    nonce?: number | bigint;
};
export type BuiltUserOperation = {
    /**
     * - The fully-populated UserOperation ready to sign.
     */
    userOp: import('abstractionkit').UserOperationV7;
    /**
     * - The Safe account that will execute the operation.
     */
    smartAccount: import('abstractionkit').SafeAccountV0_3_0;
    /**
     * - The paymaster mode used to build the operation.
     */
    mode: 'native' | 'sponsored' | 'token';
    /**
     * - The chain id captured at build time.
     */
    chainId: bigint;
    /**
     * - The paymaster token quote, present only in token mode.
     */
    tokenQuote?: import('abstractionkit').TokenQuote;
};
export type OnChainIdentifier = {
    /**
     * - The project name included in the 50-byte on-chain marker.
     */
    project: string;
    /**
     * - The platform type (default: 'Web').
     */
    platform?: "Web" | "Mobile" | "Safe App" | "Widget";
    /**
     * - The tool name used to create the UserOperation.
     */
    tool?: string;
    /**
     * - Semver-style tool version string included in the on-chain marker (e.g. "1.0.0").
     */
    toolVersion?: string;
};
export type EvmErc4337WalletCommonConfig = {
    /**
     * - The blockchain's id (e.g., 1 for ethereum).
     */
    chainId: number;
    /**
     * - The url of the rpc provider, an already-built ethers `Provider` (reused as-is), or an instance of a class that implements eip-1193. It's also possible to provide an array of these instead. In such case, connection errors will cause the wallet to automatically fallback on the next provider in the list.
     */
    provider: string | Provider | Eip1193Provider | Array<string | Provider | Eip1193Provider>;
    /**
     * - If set and if 'provider' is a list of urls or EIP 1193 providers, the number of additional retry attempts after the initial call fails. Total attempts = `1 + retries`. For example, `retries: 3` with 4 providers will try each provider once before throwing. If `retries` exceeds the number of providers, the failover will loop back and retry already-failed providers in round-robin order. Default: 3.
     */
    retries?: number;
    /**
     * - The url of the bundler service.
     */
    bundlerUrl: string;
    /**
     * - Optional HTTP headers sent on every request to the bundler (e.g. `{ Authorization: 'Bearer <key>' }`). Use for bundlers that require authentication.
     */
    bundlerHeaders?: Record<string, string>;
    /**
     * - Version of the Safe 4337 module set to deploy with the account (e.g. "0.3.0"). Determines the module addresses used in init code.
     */
    safeModulesVersion: string;
    /**
     * - Optional on-chain identifier. Appends a 50-byte project marker to every UserOperation callData. Pass a string to reuse it as the project name, or a full object for more control.
     */
    onChainIdentifier?: OnChainIdentifier | string;
    /**
     * - When true, each send is placed in a fresh, independent nonce lane (a random 192-bit key at sequence 0) so concurrent or back-to-back sends don't collide on the nonce. Ordering between such sends is not guaranteed and each consumes a new EntryPoint nonce slot. Ignored when `nonceKey` is set. Overridable per call.
     */
    parallel?: boolean;
    /**
     * - Send in an explicit nonce lane. A string is hashed to a deterministic key — a reusable named lane that resumes the same sequence across sessions; a number or bigint is used as the raw uint192 key and must be within the uint192 range (0 to 2^192 - 1), otherwise the send throws (pass a bigint or string for keys above 2^53). Sends sharing a key are ordered sequentially; different keys run in parallel. Overridable per call.
     */
    nonceKey?: number | bigint | string;
};
export type EvmErc4337WalletPaymasterTokenConfig = {
    /**
     * - Whether the paymaster is sponsoring the account.
     */
    isSponsored?: false;
    /**
     * - Whether to use native coins instead of a paymaster to pay for gas fees.
     */
    useNativeCoins?: false;
    /**
     * - The url of the paymaster service.
     */
    paymasterUrl: string;
    /**
     * - Optional HTTP headers sent on every request to the paymaster (e.g. `{ Authorization: 'Bearer <key>' }`). Use for paymasters that require authentication.
     */
    paymasterHeaders?: Record<string, string>;
    /**
     * - The address of the paymaster smart contract.
     */
    paymasterAddress: string;
    /**
     * - The paymaster token configuration. An operation that approves the paymaster approves exactly its fee in this token.
     */
    paymasterToken: {
        address: string;
    };
    /**
     * - The maximum fee amount for transfer operations.
     */
    transferMaxFee?: number | bigint;
    /**
     * - The maximum fee amount for sendTransaction and signTransaction operations.
     */
    transactionMaxFee?: number | bigint;
};
export type EvmErc4337WalletSponsorshipPolicyConfig = {
    /**
     * - Whether the paymaster is sponsoring the account.
     */
    isSponsored: true;
    /**
     * - Whether to use native coins instead of a paymaster to pay for gas fees.
     */
    useNativeCoins?: false;
    /**
     * - The url of the paymaster service.
     */
    paymasterUrl: string;
    /**
     * - Optional HTTP headers sent on every request to the paymaster (e.g. `{ Authorization: 'Bearer <key>' }`). Use for paymasters that require authentication.
     */
    paymasterHeaders?: Record<string, string>;
    /**
     * - Identifier of the paymaster sponsorship policy to apply (provider-specific). Optional; some paymasters infer the policy from the project key.
     */
    sponsorshipPolicyId?: string;
};
export type EvmErc4337WalletNativeCoinsConfig = {
    /**
     * - Whether the paymaster is sponsoring the account.
     */
    isSponsored?: false;
    /**
     * - Whether to use native coins instead of a paymaster to pay for gas fees.
     */
    useNativeCoins: true;
    /**
     * - The maximum fee amount for transfer operations.
     */
    transferMaxFee?: number | bigint;
    /**
     * - The maximum fee amount for sendTransaction and signTransaction operations.
     */
    transactionMaxFee?: number | bigint;
};
export type EvmErc4337WalletConfig = EvmErc4337WalletCommonConfig & (EvmErc4337WalletPaymasterTokenConfig | EvmErc4337WalletSponsorshipPolicyConfig | EvmErc4337WalletNativeCoinsConfig);
import { WalletAccountReadOnly } from '@tetherto/wdk-wallet';
import { Bundler } from 'abstractionkit';
import { HttpTransport } from 'abstractionkit';
