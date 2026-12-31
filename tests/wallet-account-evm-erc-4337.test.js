import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'
import * as bip39 from 'bip39'
import { AbiCoder, Contract, TypedDataEncoder, ZeroAddress, dataLength, dataSlice, hashMessage, keccak256, toUtf8Bytes } from 'ethers'
import { DisposalError, InvalidSignerError, MaximumFeeExceededError, ProviderRequiredError, TransactionErrorReason, UnsupportedOperationError, ValueError } from '@tetherto/wdk-wallet'
import { PrivateKeySignerEvm, SeedSignerEvm } from '@tetherto/wdk-wallet-evm/signers'

const actualWalletEvm = await import('@tetherto/wdk-wallet-evm')
const actualAk = await import('abstractionkit')

const getAllowanceMock = jest.fn()

const WalletAccountReadOnlyEvmMock = jest.fn().mockImplementation(() => ({
  getAllowance: getAllowanceMock
}))

Object.defineProperties(WalletAccountReadOnlyEvmMock, Object.getOwnPropertyDescriptors(actualWalletEvm.WalletAccountReadOnlyEvm))

jest.unstable_mockModule('@tetherto/wdk-wallet-evm', () => ({
  ...actualWalletEvm,
  WalletAccountReadOnlyEvm: WalletAccountReadOnlyEvmMock
}))

const isDeployedMock = jest.fn()
const createUserOperationMock = jest.fn()
const signUserOperationWithSignersMock = jest.fn()
const sendUserOperationMock = jest.fn()
const getUserOperationReceiptMock = jest.fn()
const getUserOperationByHashMock = jest.fn()
const createPaymasterUserOperationMock = jest.fn()
const sendRPCRequestMock = jest.fn()
const fetchAccountNonceMock = jest.fn()

const SafeAccountMock = jest.fn().mockImplementation((address) => ({
  accountAddress: address,
  entrypointAddress: actualAk.ENTRYPOINT_V7,
  createUserOperation: createUserOperationMock,
  signUserOperationWithSigners: signUserOperationWithSignersMock
}))
SafeAccountMock.createAccountAddress = actualAk.SafeAccountV0_3_0.createAccountAddress.bind(actualAk.SafeAccountV0_3_0)
SafeAccountMock.isDeployed = isDeployedMock
SafeAccountMock.createFactoryAddressAndData = actualAk.SafeAccountV0_3_0.createFactoryAddressAndData.bind(actualAk.SafeAccountV0_3_0)

const BundlerMock = jest.fn().mockImplementation(() => ({
  sendUserOperation: sendUserOperationMock,
  getUserOperationReceipt: getUserOperationReceiptMock,
  getUserOperationByHash: getUserOperationByHashMock
}))

const Erc7677PaymasterMock = jest.fn().mockImplementation(() => ({
  createPaymasterUserOperation: createPaymasterUserOperationMock,
  sendRPCRequest: sendRPCRequestMock
}))
Erc7677PaymasterMock.detectProvider = actualAk.Erc7677Paymaster.detectProvider

jest.unstable_mockModule('abstractionkit', () => ({
  ...actualAk,
  SafeAccountV0_3_0: SafeAccountMock,
  Bundler: BundlerMock,
  Erc7677Paymaster: Erc7677PaymasterMock,
  fetchAccountNonce: fetchAccountNonceMock
}))

const { WalletAccountEvmErc4337, ConfigurationError } = await import('../index.js')

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'
const INVALID_SEED_PHRASE = 'invalid seed phrase'
const SEED = bip39.mnemonicToSeedSync(SEED_PHRASE)

const ACCOUNT = {
  path: "m/44'/60'/0'/0/0",
  address: '0x405005C7c4422390F4B334F64Cf20E0b767131d0',
  keyPair: {
    privateKey: '260905feebf1ec684f36f1599128b85f3a26c2b817f2065a2fc278398449c41f',
    publicKey: '036c082582225926b9356d95b91a4acffa3511b7cc2a14ef5338c090ea2cc3d0aa'
  }
}

const SAFE_ADDRESS = '0x120Ac3c0B46fBAf2e8452A23BD61a2Da9B139551'

const INIT_CODE_OVERRIDES = {
  c2Nonce: BigInt('0x69b348339eea4ed93f9d11931c3b894c8f9d8c7663a053024b11cb7eb4e5a1f6'),
  entrypointAddress: actualAk.ENTRYPOINT_V7,
  safe4337ModuleAddress: '0x75cf11467937ce3F2f357CE24ffc3DBF8fD5c226',
  safeModuleSetupAddress: '0x2dd68b007B46fBe91B9A7c3EDa5A7a1063cB5b47'
}

const USDT_MAINNET_ADDRESS = '0xdAC17F958D2ee523a2206206994597C13D831ec7'

const OTHER_PAYMASTER_TOKEN_ADDRESS = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'

const DUMMY_USER_OP_HASH = '0xabc123def456abc123def456abc123def456abc123def456abc123def456abc1'
const DUMMY_OP_SIGNATURE = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef1c'

const DUMMY_USER_OP = {
  sender: SAFE_ADDRESS,
  nonce: 0n,
  callData: '0x',
  callGasLimit: 50_000n,
  verificationGasLimit: 100_000n,
  preVerificationGas: 30_000n,
  maxFeePerGas: 10_000_000_000n,
  maxPriorityFeePerGas: 1_000_000_000n,
  paymaster: '0x888888888888Ec68A58AB8094Cc1AD20Ba3D2402',
  signature: '0x'
}

const GAS_OVERRIDES = {
  callGasLimit: 111_111n,
  verificationGasLimit: 222_222n,
  preVerificationGas: 33_333n,
  maxFeePerGas: 2_000_000_000n,
  maxPriorityFeePerGas: 1_500_000_000n
}

const EIP1193_PROVIDER = {
  request: jest.fn(async ({ method }) => {
    if (method === 'eth_chainId') return '0x1'
    return null
  })
}

const SPONSORED_CONFIG = {
  provider: EIP1193_PROVIDER,
  bundlerUrl: 'https://dummy-bundler.url/',
  paymasterUrl: 'https://dummy-paymaster.url/',
  safeModulesVersion: '0.3.0',
  isSponsored: true
}

const RECOGNIZED_PAYMASTER_URL = 'https://api.pimlico.io/v2/1/rpc?apikey=dummy-key'

const PAYMASTER_TOKEN_CONFIG = {
  provider: EIP1193_PROVIDER,
  bundlerUrl: 'https://dummy-bundler.url/',
  paymasterUrl: RECOGNIZED_PAYMASTER_URL,
  paymasterAddress: '0x888888888888Ec68A58AB8094Cc1AD20Ba3D2402',
  paymasterToken: { address: USDT_MAINNET_ADDRESS },
  safeModulesVersion: '0.3.0'
}

const toHex = (bytes) => Buffer.from(bytes).toString('hex')

const ERC6492_MAGIC_BYTES = '0x' + '6492'.repeat(16)

// Splits an erc-6492 signature into its suffix and its (factory, factoryData, signature) wrapper.
const decodeErc6492Signature = (signature) => ({
  suffix: dataSlice(signature, dataLength(signature) - 32),
  wrapper: AbiCoder.defaultAbiCoder().decode(['address', 'bytes', 'bytes'], dataSlice(signature, 0, dataLength(signature) - 32))
})

describe('@tetherto/wdk-wallet-evm-erc-4337', () => {
  describe('WalletAccountEvmErc4337', () => {
    let account

    beforeEach(() => {
      jest.clearAllMocks()

      isDeployedMock.mockResolvedValue(true)
      createUserOperationMock.mockResolvedValue({ ...DUMMY_USER_OP })
      createPaymasterUserOperationMock.mockResolvedValue({ userOperation: { ...DUMMY_USER_OP } })
      fetchAccountNonceMock.mockResolvedValue(0n)

      account = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", SPONSORED_CONFIG)
    })

    afterEach(() => {
      account.dispose()
    })

    describe('constructor', () => {
      test('should successfully initialize an account for the given seed phrase and path', () => {
        expect(account.path).toBe(ACCOUNT.path)
        expect(toHex(account.keyPair.privateKey)).toBe(ACCOUNT.keyPair.privateKey)
        expect(toHex(account.keyPair.publicKey)).toBe(ACCOUNT.keyPair.publicKey)
      })

      test('should successfully initialize an account for the given seed and path', () => {
        const acc = new WalletAccountEvmErc4337(SEED, "0'/0/0", SPONSORED_CONFIG)

        expect(acc.path).toBe(ACCOUNT.path)
        expect(toHex(acc.keyPair.privateKey)).toBe(ACCOUNT.keyPair.privateKey)
        expect(toHex(acc.keyPair.publicKey)).toBe(ACCOUNT.keyPair.publicKey)
      })

      test('should derive the safe address from the owner address', async () => {
        expect(await account.getAddress()).toBe(SAFE_ADDRESS)
      })

      test('should throw if the seed phrase is invalid', () => {
        expect(() => { new WalletAccountEvmErc4337(INVALID_SEED_PHRASE, "0'/0/0", SPONSORED_CONFIG) })
          .toThrow(new ValueError('The seed phrase is invalid.'))
      })

      test('should throw if the path is invalid', () => {
        expect(() => { new WalletAccountEvmErc4337(SEED_PHRASE, "a'/b/c", SPONSORED_CONFIG) })
          .toThrow('invalid path component')
      })

      test('should throw if the safe modules version is not supported', () => {
        expect(() => new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", { ...SPONSORED_CONFIG, safeModulesVersion: '0.2.0' }))
          .toThrow(new ConfigurationError('Unsupported safe modules version: 0.2.0'))
      })
    })

    describe('constructor with a seed and no path', () => {
      test('should default to the first account', async () => {
        const acc = new WalletAccountEvmErc4337(SEED_PHRASE, SPONSORED_CONFIG)

        expect(acc.path).toBe(ACCOUNT.path)
        expect(await acc.getAddress()).toBe(SAFE_ADDRESS)

        acc.dispose()
      })
    })

    describe('constructor with a signer', () => {
      let signer

      beforeEach(async () => {
        signer = await new SeedSignerEvm(SEED_PHRASE, "m/44'/60'").derive("0'/0/0")
      })

      afterEach(() => {
        signer.dispose()
      })

      test('should derive the same safe address as the equivalent seed account', async () => {
        const acc = new WalletAccountEvmErc4337(signer, SPONSORED_CONFIG)

        expect(await acc.getAddress()).toBe(SAFE_ADDRESS)
        expect(acc.path).toBe(ACCOUNT.path)
        expect(acc.keyPair).toEqual(signer.keyPair)
      })

      test('should sign messages through the signer', async () => {
        const acc = new WalletAccountEvmErc4337(signer, SPONSORED_CONFIG)

        expect(await acc.sign('Dummy message to sign.')).toBe(await account.sign('Dummy message to sign.'))
      })

      test('should not wipe the signer on disposal by default', () => {
        const acc = new WalletAccountEvmErc4337(signer, SPONSORED_CONFIG)

        acc.dispose()

        expect(signer.keyPair.privateKey).not.toBeNull()
      })

      test('should wipe the signer on disposal if shouldWipeSignerOnDisposal is set', () => {
        const acc = new WalletAccountEvmErc4337(signer, { ...SPONSORED_CONFIG, shouldWipeSignerOnDisposal: true })

        acc.dispose()

        expect(signer.keyPair.privateKey).toBeNull()
      })

      test('should predict the safe address from getAddress() when the signer has no sync address', async () => {
        const getAddress = jest.fn().mockResolvedValue(ACCOUNT.address)
        const lazySigner = { isDerivable: false, path: null, keyPair: null, getAddress, dispose: () => {} }

        const acc = new WalletAccountEvmErc4337(lazySigner, SPONSORED_CONFIG)

        expect(getAddress).not.toHaveBeenCalled()
        expect(await acc.getAddress()).toBe(SAFE_ADDRESS)
        expect(await acc.getAddress()).toBe(SAFE_ADDRESS)
        expect(getAddress).toHaveBeenCalledTimes(1)
      })

      test('should throw on getAddress if the signer address is not a valid evm address', async () => {
        const badSigner = { isDerivable: false, path: null, keyPair: null, getAddress: async () => 'not-an-address', dispose: () => {} }

        await expect(new WalletAccountEvmErc4337(badSigner, SPONSORED_CONFIG).getAddress())
          .rejects.toThrow(ValueError)
      })
    })

    describe('constructor ownership of the seed signer', () => {
      test('should wipe the seed signer if the construction fails', () => {
        const disposeSpy = jest.spyOn(SeedSignerEvm.prototype, 'dispose')

        expect(() => new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", { ...SPONSORED_CONFIG, safeModulesVersion: '0.2.0' }))
          .toThrow(ConfigurationError)

        expect(disposeSpy).toHaveBeenCalledTimes(1)

        disposeSpy.mockRestore()
      })

      test.each([
        ['no path and no configuration', [SEED_PHRASE]],
        ['a path and no configuration', [SEED_PHRASE, "0'/0/0"]]
      ])('should wipe the seed signer if the account is created with %s', (_, args) => {
        const disposeSpy = jest.spyOn(SeedSignerEvm.prototype, 'dispose')

        expect(() => new WalletAccountEvmErc4337(...args)).toThrow(TypeError)

        expect(disposeSpy).toHaveBeenCalledTimes(1)

        disposeSpy.mockRestore()
      })

      test('should wipe the seed signer on disposal', () => {
        const acc = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", SPONSORED_CONFIG)

        acc.dispose()

        expect(acc.keyPair.privateKey).toBeNull()
      })
    })

    describe('fromPrivateKey', () => {
      const TYPED_DATA = {
        domain: { name: 'TestApp', version: '1', chainId: 1, verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC' },
        types: { Mail: [{ name: 'contents', type: 'string' }] },
        message: { contents: 'Hello' }
      }

      const TRANSACTION = { to: ACCOUNT.address, value: 1, data: '0x' }

      let privateKeyAccount

      beforeEach(() => {
        privateKeyAccount = WalletAccountEvmErc4337.fromPrivateKey(ACCOUNT.keyPair.privateKey, SPONSORED_CONFIG)
      })

      afterEach(() => {
        privateKeyAccount.dispose()
      })

      test('should create an account owned by the private key', async () => {
        expect(privateKeyAccount).toBeInstanceOf(WalletAccountEvmErc4337)
        expect(await privateKeyAccount.getAddress()).toBe(SAFE_ADDRESS)
        expect(privateKeyAccount.path).toBeNull()
        expect(toHex(privateKeyAccount.keyPair.privateKey)).toBe(ACCOUNT.keyPair.privateKey)
        expect(toHex(privateKeyAccount.keyPair.publicKey)).toBe(ACCOUNT.keyPair.publicKey)
      })

      test('should sign like the equivalent seed account', async () => {
        expect(await privateKeyAccount.sign('Dummy message to sign.')).toBe(await account.sign('Dummy message to sign.'))
        expect(await privateKeyAccount.signTypedData(TYPED_DATA)).toBe(await account.signTypedData(TYPED_DATA))
      })

      test('should wipe the private key on disposal', () => {
        privateKeyAccount.dispose()

        expect(privateKeyAccount.keyPair.privateKey).toBeNull()
      })

      test('should wipe the private key if the construction fails', () => {
        const disposeSpy = jest.spyOn(PrivateKeySignerEvm.prototype, 'dispose')

        expect(() => WalletAccountEvmErc4337.fromPrivateKey(ACCOUNT.keyPair.privateKey, { ...SPONSORED_CONFIG, safeModulesVersion: '0.2.0' }))
          .toThrow(ConfigurationError)

        expect(disposeSpy).toHaveBeenCalledTimes(1)

        disposeSpy.mockRestore()
      })

      test('should sign user operations through the signer typed data, without relying on its internals', async () => {
        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)

        await privateKeyAccount.signTransaction(TRANSACTION)

        const [, [ownerSigner]] = signUserOperationWithSignersMock.mock.calls[0]

        expect(ownerSigner.address).toBe(ACCOUNT.address)
        expect(ownerSigner.signHash).toBeUndefined()
        const rawSigner = new PrivateKeySignerEvm(ACCOUNT.keyPair.privateKey)
        expect(await ownerSigner.signTypedData(TYPED_DATA)).toBe(await rawSigner.signTypedData(TYPED_DATA))
        rawSigner.dispose()
      })
    })

    describe('fromSafeAddress', () => {
      test('should throw because a writable account cannot be created from a safe address', () => {
        const SAFE_ADDRESS = '0xFE0847a52f1C75A01B06cFC636c87683E72a6029'

        expect(() => WalletAccountEvmErc4337.fromSafeAddress(SAFE_ADDRESS, SPONSORED_CONFIG))
          .toThrow(expect.objectContaining({ name: 'UnsupportedOperationError' }))
        expect(() => WalletAccountEvmErc4337.fromSafeAddress(SAFE_ADDRESS, SPONSORED_CONFIG))
          .toThrow(new UnsupportedOperationError('fromSafeAddress(safeAddress, config)'))
      })
    })

    describe('safeAddress option', () => {
      const PINNED_SAFE_ADDRESS = '0xFE0847a52f1C75A01B06cFC636c87683E72a6029'
      const TRANSACTION = { to: ACCOUNT.address, value: 1, data: '0x' }

      const coder = AbiCoder.defaultAbiCoder()

      const NOT_OWNER_ERROR = new ConfigurationError(`The signer '${ACCOUNT.address}' is not an owner of a safe deployed at '${PINNED_SAFE_ADDRESS}'.`)

      // Answers `isOwner(address)` like a safe owned by `owner`; `call` overrides the eth_call behavior.
      const safeProvider = ({ owner = ACCOUNT.address, call } = {}) => ({
        request: jest.fn(async ({ method, params }) => {
          if (method === 'eth_chainId') return '0x1'
          if (method !== 'eth_call') return null
          if (call) return call()

          const [queried] = coder.decode(['address'], '0x' + params[0].data.slice(10))
          return coder.encode(['bool'], [queried.toLowerCase() === owner.toLowerCase()])
        })
      })

      const ethCalls = (provider) => provider.request.mock.calls.filter(([{ method }]) => method === 'eth_call')

      const pinned = (provider, safeAddress = PINNED_SAFE_ADDRESS) =>
        new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", { ...SPONSORED_CONFIG, provider, safeAddress })

      let acc

      afterEach(() => {
        acc?.dispose()
        acc = undefined
      })

      test('should use the given safe address, checksummed, as the account address', async () => {
        acc = pinned(safeProvider(), PINNED_SAFE_ADDRESS.toLowerCase())

        expect(await acc.getAddress()).toBe(PINNED_SAFE_ADDRESS)
      })

      test('should not ask the signer for its address to resolve the account address', async () => {
        const getAddress = jest.fn().mockResolvedValue(ACCOUNT.address)
        const lazySigner = { isDerivable: false, path: null, keyPair: null, getAddress, signTypedData: jest.fn(), dispose: () => {} }

        acc = new WalletAccountEvmErc4337(lazySigner, { ...SPONSORED_CONFIG, safeAddress: PINNED_SAFE_ADDRESS })

        expect(await acc.getAddress()).toBe(PINNED_SAFE_ADDRESS)
        expect(getAddress).not.toHaveBeenCalled()
      })

      test('should treat a null safe address as not set', async () => {
        acc = pinned(safeProvider(), null)

        expect(await acc.getAddress()).toBe(SAFE_ADDRESS)
      })

      test('should throw and wipe the seed signer if the safe address is not well-formed', () => {
        const disposeSpy = jest.spyOn(SeedSignerEvm.prototype, 'dispose')

        expect(() => pinned(safeProvider(), '0x123'))
          .toThrow(new ValueError("Invalid safe address: '0x123'."))
        expect(disposeSpy).toHaveBeenCalledTimes(1)

        disposeSpy.mockRestore()
      })

      test('should send user operations from the given safe if the signer is an owner', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        acc = pinned(safeProvider())

        const { hash } = await acc.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(SafeAccountMock).toHaveBeenCalledWith(PINNED_SAFE_ADDRESS, INIT_CODE_OVERRIDES)
      })

      test('should sign messages for the given safe if the signer is an owner', async () => {
        acc = pinned(safeProvider())
        const signTypedDataSpy = jest.spyOn(acc._signer, 'signTypedData')

        await acc.sign('Dummy message to sign.')

        expect(signTypedDataSpy).toHaveBeenCalledWith(expect.objectContaining({
          domain: { chainId: 1, verifyingContract: PINNED_SAFE_ADDRESS }
        }))
      })

      test('should check the safe only once', async () => {
        const provider = safeProvider()
        acc = pinned(provider)

        await acc.sign('a')
        await acc.sign('b')

        expect(ethCalls(provider)).toHaveLength(1)
      })

      test('should not check the safe if it is the signer\'s own predicted safe', async () => {
        const provider = safeProvider()
        acc = pinned(provider, SAFE_ADDRESS)

        expect(await acc.sign('Dummy message to sign.')).toBe(await account.sign('Dummy message to sign.'))
        expect(ethCalls(provider)).toHaveLength(0)
      })

      test('should throw if the signer is not an owner of the safe', async () => {
        acc = pinned(safeProvider({ owner: '0x1111111111111111111111111111111111111111' }))

        await expect(acc.sendTransaction(TRANSACTION)).rejects.toThrow(NOT_OWNER_ERROR)
        await expect(acc.sign('Dummy message to sign.')).rejects.toThrow(NOT_OWNER_ERROR)
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should quote transactions without checking the safe', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })
        const provider = safeProvider({ owner: '0x1111111111111111111111111111111111111111' })
        acc = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", { ...PAYMASTER_TOKEN_CONFIG, provider, safeAddress: PINNED_SAFE_ADDRESS })

        const { fee } = await acc.quoteSendTransaction(TRANSACTION)

        expect(fee).toBe(600_000n)
        expect(SafeAccountMock).toHaveBeenCalledWith(PINNED_SAFE_ADDRESS, INIT_CODE_OVERRIDES)
        expect(ethCalls(provider)).toHaveLength(0)
      })

      test('should throw if there is no contract at the safe address', async () => {
        acc = pinned(safeProvider({ call: () => '0x' }))

        await expect(acc.sendTransaction(TRANSACTION)).rejects.toThrow(NOT_OWNER_ERROR)
      })

      test('should throw if the contract at the safe address is not a safe', async () => {
        acc = pinned(safeProvider({ call: () => { throw new Error('execution reverted') } }))

        await expect(acc.signTransaction(TRANSACTION)).rejects.toThrow(NOT_OWNER_ERROR)
      })

      test('should propagate rpc failures without caching the check', async () => {
        let fail = true
        const provider = safeProvider({
          call: () => {
            if (fail) throw new Error('network down')
            return coder.encode(['bool'], [true])
          }
        })
        acc = pinned(provider)

        await expect(acc.sign('a')).rejects.not.toThrow(ConfigurationError)

        fail = false

        await expect(acc.sign('a')).resolves.toBeDefined()
      })

      test('should return a read-only account bound to the given safe', async () => {
        acc = pinned(safeProvider())

        const readOnlyAccount = await acc.toReadOnlyAccount()

        expect(await readOnlyAccount.getAddress()).toBe(PINNED_SAFE_ADDRESS)
        expect(await readOnlyAccount._getOwnerAddress()).toBeUndefined()
      })
    })

    describe('sign', () => {
      const MESSAGE = 'Dummy message to sign.'
      const EXPECTED_SIGNATURE = '0x78d4361db73e2b4168dca0ad5abf3556c8381c3fc684cf2121e98a480d177e224d51cf8ac75f76ae3ac5453fb05ab70ae259885dceab18e7bd6007a72841829a1c'

      test('should return the safe message signature', async () => {
        const signature = await account.sign(MESSAGE)

        expect(signature).toBe(EXPECTED_SIGNATURE)
      })

      test('should sign the message wrapped in the safe message typed data', async () => {
        const signTypedDataSpy = jest.spyOn(account._signer, 'signTypedData')

        await account.sign(MESSAGE)

        expect(signTypedDataSpy).toHaveBeenCalledWith({
          domain: { chainId: 1, verifyingContract: SAFE_ADDRESS },
          types: { SafeMessage: [{ type: 'bytes', name: 'message' }] },
          message: { message: hashMessage(MESSAGE) }
        })
      })

      describe('when the safe is not deployed', () => {
        beforeEach(() => {
          isDeployedMock.mockResolvedValue(false)
        })

        test('should wrap the safe message signature in an erc-6492 signature that deploys the safe', async () => {
          const signature = await account.sign(MESSAGE)

          const { suffix, wrapper: [factory, factoryData, innerSignature] } = decodeErc6492Signature(signature)
          const [expectedFactory, expectedFactoryData] = actualAk.SafeAccountV0_3_0.createFactoryAddressAndData([ACCOUNT.address], INIT_CODE_OVERRIDES)

          expect(suffix).toBe(ERC6492_MAGIC_BYTES)
          expect(factory).toBe(expectedFactory)
          expect(factoryData).toBe(expectedFactoryData)
          expect(innerSignature).toBe(EXPECTED_SIGNATURE)
        })

        test('should return a signature that the account verifies and that unwraps to the safe message signature', async () => {
          const signature = await account.sign(MESSAGE)

          expect(await account.verify(MESSAGE, signature)).toBe(true)
          expect(WalletAccountEvmErc4337.unwrapErc6492Signature(signature)).toBe(EXPECTED_SIGNATURE)
        })
      })
    })

    describe('signTypedData', () => {
      const TYPED_DATA = {
        domain: {
          name: 'TestApp',
          version: '1',
          chainId: 1,
          verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC'
        },
        types: {
          Person: [
            { name: 'name', type: 'string' },
            { name: 'wallet', type: 'address' }
          ]
        },
        message: {
          name: 'Alice',
          wallet: '0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826'
        }
      }

      const EXPECTED_TYPED_DATA_SIGNATURE = '0xe4302799fdbe978090b992d6713cd87098f4e9ac7a4f62a5b648fc49df8321d77dd51eea1071048ffbb1e03e2ae037e104b3fa97a1995bf39c687f33d81116891c'

      test('should return the safe message signature', async () => {
        const signature = await account.signTypedData(TYPED_DATA)

        expect(signature).toBe(EXPECTED_TYPED_DATA_SIGNATURE)
      })

      test('should sign the typed data hash wrapped in the safe message typed data', async () => {
        const signTypedDataSpy = jest.spyOn(account._signer, 'signTypedData')

        await account.signTypedData(TYPED_DATA)

        expect(signTypedDataSpy).toHaveBeenCalledWith({
          domain: { chainId: 1, verifyingContract: SAFE_ADDRESS },
          types: { SafeMessage: [{ type: 'bytes', name: 'message' }] },
          message: { message: TypedDataEncoder.hash(TYPED_DATA.domain, TYPED_DATA.types, TYPED_DATA.message) }
        })
      })

      test('should wrap the safe message signature in an erc-6492 signature while the safe is not deployed', async () => {
        isDeployedMock.mockResolvedValue(false)

        const signature = await account.signTypedData(TYPED_DATA)

        const { suffix, wrapper: [, , innerSignature] } = decodeErc6492Signature(signature)

        expect(suffix).toBe(ERC6492_MAGIC_BYTES)
        expect(innerSignature).toBe(EXPECTED_TYPED_DATA_SIGNATURE)
        expect(await account.verifyTypedData(TYPED_DATA, signature)).toBe(true)
      })
    })

    describe('quoteSendTransaction', () => {
      test('should return zero fee for sponsored transactions', async () => {
        const { fee } = await account.quoteSendTransaction({ to: ACCOUNT.address, value: 1, data: '0x' })

        expect(fee).toBe(0n)
        expect(createUserOperationMock).not.toHaveBeenCalled()
      })

      test('should return the fee in paymaster token base units with the tolerance applied and approve that fee to the paymaster', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        const { fee } = await pmAccount.quoteSendTransaction({ to: ACCOUNT.address, value: 1, data: '0x' })

        expect(fee).toBe(600_000n)
        expect(SafeAccountMock).toHaveBeenCalledWith(SAFE_ADDRESS, INIT_CODE_OVERRIDES)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledWith(
          SafeAccountMock.mock.results[0].value,
          { ...DUMMY_USER_OP },
          new actualAk.HttpTransport(PAYMASTER_TOKEN_CONFIG.bundlerUrl, {}),
          { token: USDT_MAINNET_ADDRESS },
          { entrypoint: actualAk.ENTRYPOINT_V7, approveAmountPercentageMultiplier: 20 }
        )
        expect(createPaymasterUserOperationMock).toHaveBeenCalledTimes(1)
      })

      test('should re-validate the merged config when a per-call override is provided', async () => {
        await expect(account.quoteSendTransaction(
          { to: ACCOUNT.address, value: 1, data: '0x' },
          { isSponsored: false }
        )).rejects.toThrow('Missing required paymaster token configuration fields: paymasterAddress, paymasterToken.')
      })

      test('should return the approved token fee for a signed user operation in token-paymaster mode', async () => {
        const tokenFee = 600_000n
        const baseCallData = actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction({
          to: ACCOUNT.address,
          value: 1n,
          data: '0x'
        })
        const callDataWithApprove = actualAk.SafeAccountV0_3_0.prependTokenPaymasterApproveToCallDataStatic(
          baseCallData,
          USDT_MAINNET_ADDRESS,
          PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          tokenFee
        )
        const signedUserOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData: callDataWithApprove + 'ab'.repeat(50), // simulates 50-byte onChainIdentifier suffix
          signature: DUMMY_OP_SIGNATURE
        }

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)
        const { fee } = await pmAccount.quoteSendTransaction(signedUserOp)
        expect(fee).toBe(tokenFee)
      })

      test('should return the approved token fee for mainnet USDT two-step zero-reset approval layout', async () => {
        const tokenFee = 96_000n
        const baseCallData = actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction({
          to: ACCOUNT.address,
          value: 1n,
          data: '0x'
        })
        // AbstractionKit prepends approve(pm, fee) then prepends approve(pm, 0) in front of it for mainnet USDT.
        const withFeeApprove = actualAk.SafeAccountV0_3_0.prependTokenPaymasterApproveToCallDataStatic(
          baseCallData,
          USDT_MAINNET_ADDRESS,
          PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          tokenFee
        )
        const withUsdtZeroReset = actualAk.SafeAccountV0_3_0.prependTokenPaymasterApproveToCallDataStatic(
          withFeeApprove,
          USDT_MAINNET_ADDRESS,
          PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          0n
        )
        const signedUserOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData: withUsdtZeroReset,
          signature: DUMMY_OP_SIGNATURE
        }

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)
        expect((await pmAccount.quoteSendTransaction(signedUserOp)).fee).toBe(tokenFee)
        // Also holds when quoted on a native or sponsored account without paymasterToken in config.
        expect((await account.quoteSendTransaction(signedUserOp)).fee).toBe(tokenFee)
      })

      test('should read only the prepended paymaster approval and not a user approval to the same spender', async () => {
        const paymasterFee = 120_000n
        const userApproveAmount = 50_000_000n
        const approveAbi = ['function approve(address spender, uint256 amount)']
        const userApproveData = new Contract(USDT_MAINNET_ADDRESS, approveAbi).interface.encodeFunctionData(
          'approve',
          [PAYMASTER_TOKEN_CONFIG.paymasterAddress, userApproveAmount]
        )
        const baseCallData = actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction({
          to: USDT_MAINNET_ADDRESS,
          value: 0n,
          data: userApproveData
        })
        const callData = actualAk.SafeAccountV0_3_0.prependTokenPaymasterApproveToCallDataStatic(
          baseCallData,
          USDT_MAINNET_ADDRESS,
          PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          paymasterFee
        )
        const signedUserOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData,
          signature: DUMMY_OP_SIGNATURE
        }

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)
        const { fee } = await pmAccount.quoteSendTransaction(signedUserOp)
        expect(fee).toBe(paymasterFee)
      })

      test('should return the approved token fee when a token-mode signed user operation is quoted on a native account', async () => {
        const otherToken = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
        const tokenFee = 250_000n
        const baseCallData = actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction({
          to: ACCOUNT.address,
          value: 1n,
          data: '0x'
        })
        const callData = actualAk.SafeAccountV0_3_0.prependTokenPaymasterApproveToCallDataStatic(
          baseCallData,
          otherToken,
          PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          tokenFee
        )
        const signedTokenOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData,
          signature: DUMMY_OP_SIGNATURE
        }

        const nativeAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          provider: EIP1193_PROVIDER,
          bundlerUrl: PAYMASTER_TOKEN_CONFIG.bundlerUrl,
          safeModulesVersion: '0.3.0',
          useNativeCoins: true
        })
        expect((await nativeAccount.quoteSendTransaction(signedTokenOp)).fee).toBe(tokenFee)
      })

      test('should return the native gas ceiling for a native signed user operation even on a sponsored account', async () => {
        const signedNativeOp = {
          ...DUMMY_USER_OP,
          paymaster: null,
          signature: DUMMY_OP_SIGNATURE
        }

        const { fee } = await account.quoteSendTransaction(signedNativeOp)
        expect(fee).toBe(2_160_000_000_000_000n)
      })

      test('should return zero fee for a sponsored signed user operation even on a native-coin account', async () => {
        const signedSponsoredOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData: actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction({
            to: ACCOUNT.address,
            value: 1n,
            data: '0x'
          }),
          signature: DUMMY_OP_SIGNATURE
        }

        const nativeAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          provider: EIP1193_PROVIDER,
          bundlerUrl: PAYMASTER_TOKEN_CONFIG.bundlerUrl,
          safeModulesVersion: '0.3.0',
          useNativeCoins: true
        })
        const { fee } = await nativeAccount.quoteSendTransaction(signedSponsoredOp)
        expect(fee).toBe(0n)
      })

      test('should extract the token fee regardless of which executeUserOp selector or paymasterToken is configured', async () => {
        const otherToken = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
        const tokenFee = 333_000n
        const baseCallData = actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction(
          { to: ACCOUNT.address, value: 1n, data: '0x' },
          { safeModuleExecutorFunctionSelector: actualAk.SafeModuleExecutorFunctionSelector.executeUserOp }
        )
        expect(baseCallData.slice(0, 10)).toBe(actualAk.SafeModuleExecutorFunctionSelector.executeUserOp)
        const callData = actualAk.SafeAccountV0_3_0.prependTokenPaymasterApproveToCallDataStatic(
          baseCallData,
          otherToken,
          PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          tokenFee
        )
        expect(callData.slice(0, 10)).toBe(actualAk.SafeModuleExecutorFunctionSelector.executeUserOp)
        const signedOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData,
          signature: DUMMY_OP_SIGNATURE
        }

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)
        expect((await pmAccount.quoteSendTransaction(signedOp)).fee).toBe(tokenFee)
      })

      test('should fall back to the native gas ceiling when a paymaster op without an approval is quoted on a token account without isSponsored override', async () => {
        const signedOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData: actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction({
            to: ACCOUNT.address,
            value: 1n,
            data: '0x'
          }),
          signature: DUMMY_OP_SIGNATURE
        }

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)
        expect((await pmAccount.quoteSendTransaction(signedOp)).fee).toBe(2_160_000_000_000_000n)
      })
    })

    describe('sendTransaction', () => {
      const TRANSACTION = { to: ACCOUNT.address, value: 1, data: '0x' }
      const RECIPIENT = '0xa460AEbce0d3A4BecAd8ccf9D6D4861296c503Bd'

      test.each([
        ['no paymaster', null],
        ['the zero address', ZeroAddress],
        ['an empty hex string', '0x']
      ])('should not sign or send a sponsored transaction when the paymaster RPC returns %s', async (_, paymaster) => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP, paymaster }
        })

        const promise = account.sendTransaction(TRANSACTION)

        await expect(promise).rejects.toBeInstanceOf(ConfigurationError)
        await expect(promise).rejects.toThrow('The paymaster RPC returned no paymaster for the sponsored user operation.')

        expect(signUserOperationWithSignersMock).not.toHaveBeenCalled()
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should return the approved token fee when sending a signed user operation in token-paymaster mode', async () => {
        const tokenFee = 600_000n
        const baseCallData = actualAk.SafeAccountV0_3_0.createAccountCallDataSingleTransaction({
          to: ACCOUNT.address,
          value: 1n,
          data: '0x'
        })
        const callDataWithApprove = actualAk.SafeAccountV0_3_0.prependTokenPaymasterApproveToCallDataStatic(
          baseCallData,
          USDT_MAINNET_ADDRESS,
          PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          tokenFee
        )
        const signedUserOp = {
          ...DUMMY_USER_OP,
          paymaster: PAYMASTER_TOKEN_CONFIG.paymasterAddress,
          callData: callDataWithApprove + 'ab'.repeat(50),
          signature: DUMMY_OP_SIGNATURE
        }

        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)
        const { hash, fee } = await pmAccount.sendTransaction(signedUserOp)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(tokenFee)
        expect(sendUserOperationMock).toHaveBeenCalledWith(signedUserOp, actualAk.ENTRYPOINT_V7)
      })

      test('should successfully send a sponsored transaction', async () => {
        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const { hash, fee } = await account.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(sendUserOperationMock).toHaveBeenCalledWith(
          { ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE },
          actualAk.ENTRYPOINT_V7
        )
      })

      test('should successfully send a non-sponsored transaction with no prior quote', async () => {
        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        const { hash, fee } = await pmAccount.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(600_000n)
        expect(sendUserOperationMock).toHaveBeenCalledWith(
          { ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE },
          actualAk.ENTRYPOINT_V7
        )
      })

      test('should reuse the user operation built by a previous quote for the same transaction', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        const { fee: quotedFee } = await pmAccount.quoteSendTransaction(TRANSACTION)
        const { hash, fee } = await pmAccount.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(quotedFee)
        expect(createUserOperationMock).toHaveBeenCalledTimes(1)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledTimes(1)
      })

      test('should not reuse a user operation quoted with a different paymaster address', async () => {
        const OTHER_PAYMASTER_ADDRESS = '0x1111111111111111111111111111111111111111'

        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock
          .mockResolvedValueOnce({
            userOperation: { ...DUMMY_USER_OP, paymaster: OTHER_PAYMASTER_ADDRESS },
            tokenQuote: { tokenCost: 500_000n }
          })
          .mockResolvedValue({
            userOperation: { ...DUMMY_USER_OP },
            tokenQuote: { tokenCost: 500_000n }
          })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        await pmAccount.quoteSendTransaction(TRANSACTION, { paymasterAddress: OTHER_PAYMASTER_ADDRESS })
        const { hash } = await pmAccount.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledTimes(2)
        expect(sendUserOperationMock).toHaveBeenCalledWith(
          { ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE },
          actualAk.ENTRYPOINT_V7
        )
      })

      test('should not reuse a user operation quoted with a different paymaster url', async () => {
        const OTHER_RECOGNIZED_PAYMASTER_URL = 'https://api.pimlico.io/v2/1/rpc?apikey=dummy-other-key'
        const OTHER_PAYMASTER_DATA = '0xdeadbeef'

        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock
          .mockResolvedValueOnce({
            userOperation: { ...DUMMY_USER_OP, paymasterData: OTHER_PAYMASTER_DATA },
            tokenQuote: { tokenCost: 500_000n }
          })
          .mockResolvedValue({
            userOperation: { ...DUMMY_USER_OP },
            tokenQuote: { tokenCost: 500_000n }
          })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        await pmAccount.quoteSendTransaction(TRANSACTION, { paymasterUrl: OTHER_RECOGNIZED_PAYMASTER_URL })
        const { hash } = await pmAccount.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledTimes(2)
        expect(sendUserOperationMock).toHaveBeenCalledWith(
          { ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE },
          actualAk.ENTRYPOINT_V7
        )
      })

      test('should throw if the fee exceeds the transaction max fee configuration', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 0n
        })

        const promise = pmAccount.sendTransaction(TRANSACTION)

        await expect(promise).rejects.toThrow(MaximumFeeExceededError)
        await expect(promise).rejects.toThrow('Exceeded maximum fee cost for transaction operation.')

        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should allow a fee exactly equal to the transaction max fee configuration', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 600_000n
        })

        const { hash, fee } = await pmAccount.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(600_000n)
      })

      test('should check the transaction max fee in token units with a paymaster abstractionkit does not recognize', async () => {
        const UNRECOGNIZED_PAYMASTER_URL = 'https://dummy-paymaster.url/'

        sendRPCRequestMock.mockResolvedValue({ tokens: [{ address: USDT_MAINNET_ADDRESS, exchangeRate: '0x77359400' }] })
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        // Like abstractionkit, quote the token cost of an unrecognized paymaster only when given the exchange rate.
        createPaymasterUserOperationMock.mockImplementation(async (smartAccount, userOperation, bundlerRpc, context) => ({
          userOperation: { ...DUMMY_USER_OP },
          ...(context.exchangeRate === 2_000_000_000n && { tokenQuote: { tokenCost: 500_000n } })
        }))

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          paymasterUrl: UNRECOGNIZED_PAYMASTER_URL,
          transactionMaxFee: 600_000n
        })

        const { hash, fee } = await pmAccount.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(600_000n)
        expect(sendRPCRequestMock).toHaveBeenCalledWith('pm_supportedERC20Tokens', [actualAk.ENTRYPOINT_V7])
      })

      test('should keep the account transaction max fee when the call sets it to undefined', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 0n
        })

        const promise = pmAccount.sendTransaction(TRANSACTION, { transactionMaxFee: undefined })

        await expect(promise).rejects.toThrow(new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.'))

        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should apply the transaction max fee the call sets instead of the account one', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 0n
        })

        const { hash, fee } = await pmAccount.sendTransaction(TRANSACTION, { transactionMaxFee: 600_000n })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(600_000n)
      })

      test('should throw if the call switches the paymaster token without its own transaction max fee', async () => {
        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 600_000n
        })

        const promise = pmAccount.sendTransaction(TRANSACTION, { paymasterToken: { address: OTHER_PAYMASTER_TOKEN_ADDRESS } })

        await expect(promise).rejects.toThrow(new ValueError("The call options change the payment mode or paymaster token, so they must also set 'transactionMaxFee' in the new unit."))

        expect(createPaymasterUserOperationMock).not.toHaveBeenCalled()
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should reuse the quoted operation, which requests an approval of the token cost plus 20%', async () => {
        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        await pmAccount.quoteSendTransaction(TRANSACTION)
        const { hash, fee } = await pmAccount.sendTransaction(TRANSACTION)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(600_000n)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledTimes(1)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledWith(
          SafeAccountMock.mock.results[0].value,
          { ...DUMMY_USER_OP },
          new actualAk.HttpTransport(PAYMASTER_TOKEN_CONFIG.bundlerUrl, {}),
          { token: USDT_MAINNET_ADDRESS },
          { entrypoint: actualAk.ENTRYPOINT_V7, approveAmountPercentageMultiplier: 20 }
        )
        expect(sendUserOperationMock).toHaveBeenCalledWith(
          { ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE },
          actualAk.ENTRYPOINT_V7
        )
      })

      test("should throw if the paymaster's final response raises the token cost above the approved fee", async () => {
        const paymasterError = new actualAk.AbstractionKitError(
          'PAYMASTER_ERROR',
          'the token paymaster approval (600000) is below the token cost of the finished UserOperation (650000).',
          { context: { approveAmount: '600000', tokenCost: '650000', quotedTokenCost: '500000' } }
        )
        createPaymasterUserOperationMock.mockRejectedValue(paymasterError)

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        await expect(pmAccount.sendTransaction(TRANSACTION)).rejects.toBe(paymasterError)

        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should not set a paymaster approval when a call is sponsored', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        const { hash, fee } = await pmAccount.sendTransaction(TRANSACTION, { isSponsored: true, sponsorshipPolicyId: 'dummy-policy' })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledWith(
          SafeAccountMock.mock.results[0].value,
          { ...DUMMY_USER_OP },
          new actualAk.HttpTransport(PAYMASTER_TOKEN_CONFIG.bundlerUrl, {}),
          { sponsorshipPolicyId: 'dummy-policy' },
          { entrypoint: actualAk.ENTRYPOINT_V7 }
        )
      })

      test('should send a batch of transactions in a single user operation', async () => {
        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const { hash, fee } = await account.sendTransaction([
          { to: ACCOUNT.address, value: 1, data: '0x' },
          { to: RECIPIENT, value: 2, data: '0xdead' }
        ])

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(createUserOperationMock).toHaveBeenCalledWith(
          [
            { to: ACCOUNT.address, value: 1n, data: '0x' },
            { to: RECIPIENT, value: 2n, data: '0xdead' }
          ],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true }
        )
      })

      test('should honor only the first transaction gas overrides in a batch', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        await account.sendTransaction([
          { to: ACCOUNT.address, value: 1, data: '0x', callGasLimit: 111_111 },
          { to: RECIPIENT, value: 2, data: '0x', callGasLimit: 222_222 }
        ])

        expect(createUserOperationMock).toHaveBeenCalledWith(
          [
            { to: ACCOUNT.address, value: 1n, data: '0x' },
            { to: RECIPIENT, value: 2n, data: '0x' }
          ],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true, callGasLimit: 111_111n }
        )
      })

      test('should re-validate the merged config when a per-call override is provided', async () => {
        await expect(account.sendTransaction(TRANSACTION, { isSponsored: false }))
          .rejects.toThrow('Missing required paymaster token configuration fields: paymasterAddress, paymasterToken.')
      })

      test('should reframe AA50 errors from the bundler as a paymaster funds error', async () => {
        const bundlerError = new actualAk.AbstractionKitError('BUNDLER_ERROR', 'AA50: paymaster deposit too low')
        sendUserOperationMock.mockRejectedValue(bundlerError)

        const promise = account.sendTransaction(TRANSACTION)

        await expect(promise).rejects.toThrow('Not enough funds on the safe account to repay the paymaster.')
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: bundlerError })
      })

      test('should reframe AA50 errors when broadcasting an already-signed user operation', async () => {
        const bundlerError = new actualAk.AbstractionKitError('BUNDLER_ERROR', 'AA50: paymaster deposit too low')
        sendUserOperationMock.mockRejectedValue(bundlerError)

        const promise = account.sendTransaction({ ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE })

        await expect(promise).rejects.toThrow('Not enough funds on the safe account to repay the paymaster.')
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: bundlerError })
      })

      test('should reframe AA50 errors identified only by aaCode, with no AA50 substring in the message', async () => {
        const bundlerError = new actualAk.AbstractionKitError('BUNDLER_ERROR', 'bundler eth_sendUserOperation rpc call failed', { aaCode: 'AA50' })
        sendUserOperationMock.mockRejectedValue(bundlerError)

        const promise = account.sendTransaction(TRANSACTION)

        await expect(promise).rejects.toThrow('Not enough funds on the safe account to repay the paymaster.')
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: bundlerError })
      })

      test('should reframe AA50 errors identified only by aaCode when broadcasting an already-signed user operation', async () => {
        const bundlerError = new actualAk.AbstractionKitError('BUNDLER_ERROR', 'bundler eth_sendUserOperation rpc call failed', { aaCode: 'AA50' })
        sendUserOperationMock.mockRejectedValue(bundlerError)

        const promise = account.sendTransaction({ ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE })

        await expect(promise).rejects.toThrow('Not enough funds on the safe account to repay the paymaster.')
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: bundlerError })
      })

      test('should reframe AA50 errors surfaced while building the user operation', async () => {
        const paymasterError = new actualAk.AbstractionKitError('SIMULATE_PAYMASTER_VALIDATION', 'AA50: paymaster deposit too low')
        createPaymasterUserOperationMock.mockRejectedValue(paymasterError)

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        const promise = pmAccount.sendTransaction(TRANSACTION)

        await expect(promise).rejects.toThrow('Not enough funds on the safe account to repay the paymaster.')
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: paymasterError })
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })
    })

    describe('nonce lanes', () => {
      const TX = { to: ACCOUNT.address, value: 1, data: '0x' }
      const MAX_UINT192 = (1n << 192n) - 1n
      const MAX_UINT64 = (1n << 64n) - 1n

      beforeEach(() => {
        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
      })

      test('should not set a nonce override on a normal send (default key-0 path)', async () => {
        await account.sendTransaction(TX)

        expect(createUserOperationMock.mock.calls[0][3].nonce).toBeUndefined()
        expect(fetchAccountNonceMock).not.toHaveBeenCalled()
      })

      test('should place a parallel send in a fresh lane (non-zero key, sequence 0) without an on-chain nonce read', async () => {
        await account.sendTransaction(TX, { parallel: true })

        const nonce = createUserOperationMock.mock.calls[0][3].nonce
        expect(nonce >> 64n).not.toBe(0n)
        expect(nonce & MAX_UINT64).toBe(0n)
        expect(fetchAccountNonceMock).not.toHaveBeenCalled()
      })

      test('should give each parallel send its own distinct lane', async () => {
        await Promise.all([account.sendTransaction(TX, { parallel: true }), account.sendTransaction(TX, { parallel: true })])

        const keyA = createUserOperationMock.mock.calls[0][3].nonce >> 64n
        const keyB = createUserOperationMock.mock.calls[1][3].nonce >> 64n
        expect(keyA).not.toBe(keyB)
      })

      test('should use a raw bigint nonceKey verbatim, at its current sequence', async () => {
        const KEY = 42n
        const FULL_NONCE = (KEY << 64n) | 3n
        fetchAccountNonceMock.mockResolvedValue(FULL_NONCE)
        const address = await account.getAddress()

        await account.sendTransaction(TX, { nonceKey: KEY })

        expect(fetchAccountNonceMock).toHaveBeenCalledWith(expect.anything(), actualAk.ENTRYPOINT_V7, address, KEY)
        expect(createUserOperationMock.mock.calls[0][3].nonce).toBe(FULL_NONCE)
      })

      test('should accept a number nonceKey as a small raw key', async () => {
        const address = await account.getAddress()

        await account.sendTransaction(TX, { nonceKey: 7 })

        expect(fetchAccountNonceMock).toHaveBeenCalledWith(expect.anything(), actualAk.ENTRYPOINT_V7, address, 7n)
      })

      test('should derive a deterministic lane key from a string nonceKey', async () => {
        const LABEL = 'payments'
        const EXPECTED_KEY = BigInt(keccak256(toUtf8Bytes(LABEL))) & MAX_UINT192
        const address = await account.getAddress()

        await account.sendTransaction(TX, { nonceKey: LABEL })

        expect(fetchAccountNonceMock).toHaveBeenCalledWith(expect.anything(), actualAk.ENTRYPOINT_V7, address, EXPECTED_KEY)
      })

      test('should reject a bigint nonceKey above the uint192 range', async () => {
        const promise = account.sendTransaction(TX, { nonceKey: MAX_UINT192 + 1n })

        await expect(promise).rejects.toThrow(ValueError)
        await expect(promise).rejects.toThrow('nonceKey must be within the uint192 range (0 to 2^192 - 1).')

        expect(fetchAccountNonceMock).not.toHaveBeenCalled()
      })

      test('should reject a negative bigint nonceKey', async () => {
        const promise = account.sendTransaction(TX, { nonceKey: -1n })

        await expect(promise).rejects.toThrow(ValueError)
        await expect(promise).rejects.toThrow('nonceKey must be within the uint192 range (0 to 2^192 - 1).')
      })
    })

    describe('signTransaction', () => {
      const TRANSACTION = { to: ACCOUNT.address, value: 1, data: '0x' }

      test('should return the signed user operation without broadcasting it', async () => {
        signUserOperationWithSignersMock.mockResolvedValue(DUMMY_OP_SIGNATURE)

        const userOp = await account.signTransaction(TRANSACTION)

        expect(userOp).toEqual({ ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE })
        // The user operation is signed in place, so the recorded argument carries the signature assigned after the call.
        expect(signUserOperationWithSignersMock).toHaveBeenCalledWith(
          { ...DUMMY_USER_OP, signature: DUMMY_OP_SIGNATURE },
          [{ address: ACCOUNT.address, signTypedData: expect.any(Function) }],
          1n
        )
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should not sign a sponsored transaction when the paymaster RPC returns no paymaster', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP, paymaster: null }
        })

        const promise = account.signTransaction(TRANSACTION)

        await expect(promise).rejects.toBeInstanceOf(ConfigurationError)
        await expect(promise).rejects.toThrow('The paymaster RPC returned no paymaster for the sponsored user operation.')

        expect(signUserOperationWithSignersMock).not.toHaveBeenCalled()
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should throw if the fee exceeds the transaction max fee configuration', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 0n
        })

        const promise = pmAccount.signTransaction(TRANSACTION)

        await expect(promise).rejects.toThrow(MaximumFeeExceededError)
        await expect(promise).rejects.toThrow('Exceeded maximum fee cost for transaction operation.')
      })

      test('should keep the account transaction max fee when the call sets it to undefined', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 0n
        })

        const promise = pmAccount.signTransaction(TRANSACTION, { transactionMaxFee: undefined })

        await expect(promise).rejects.toThrow(new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.'))

        expect(signUserOperationWithSignersMock).not.toHaveBeenCalled()
      })

      test('should throw if the call switches the paymaster token without its own transaction max fee', async () => {
        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transactionMaxFee: 600_000n
        })

        const promise = pmAccount.signTransaction(TRANSACTION, { paymasterToken: { address: OTHER_PAYMASTER_TOKEN_ADDRESS } })

        await expect(promise).rejects.toThrow(new ValueError("The call options change the payment mode or paymaster token, so they must also set 'transactionMaxFee' in the new unit."))

        expect(createPaymasterUserOperationMock).not.toHaveBeenCalled()
      })

      test('should re-validate the merged config when a per-call override is provided', async () => {
        await expect(account.signTransaction(TRANSACTION, { isSponsored: false }))
          .rejects.toThrow('Missing required paymaster token configuration fields: paymasterAddress, paymasterToken.')
      })

      test('should reframe AA50 errors surfaced while building the user operation', async () => {
        const paymasterError = new actualAk.AbstractionKitError('SIMULATE_PAYMASTER_VALIDATION', 'AA50: paymaster deposit too low')
        createPaymasterUserOperationMock.mockRejectedValue(paymasterError)

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        const promise = pmAccount.signTransaction(TRANSACTION)

        await expect(promise).rejects.toThrow('Not enough funds on the safe account to repay the paymaster.')
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: paymasterError })
      })
    })

    describe('transfer', () => {
      const TRANSFER = {
        token: USDT_MAINNET_ADDRESS,
        recipient: '0xa460AEbce0d3A4BecAd8ccf9D6D4861296c503Bd',
        amount: 100n
      }

      test('should successfully transfer tokens with the sponsored flow', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const abi = ['function transfer(address to, uint256 amount) returns (bool)']
        const contract = new Contract(USDT_MAINNET_ADDRESS, abi)
        const expectedData = contract.interface.encodeFunctionData('transfer', [TRANSFER.recipient, TRANSFER.amount])

        const { hash, fee } = await account.transfer(TRANSFER)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(createUserOperationMock).toHaveBeenCalledWith(
          [{ to: USDT_MAINNET_ADDRESS, value: 0n, data: expectedData }],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true }
        )
      })

      test('should not sign or send a sponsored transfer when the paymaster RPC returns no paymaster', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP, paymaster: null }
        })

        const promise = account.transfer(TRANSFER)

        await expect(promise).rejects.toBeInstanceOf(ConfigurationError)
        await expect(promise).rejects.toThrow('The paymaster RPC returned no paymaster for the sponsored user operation.')

        expect(signUserOperationWithSignersMock).not.toHaveBeenCalled()
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should forward the gas overrides set on the transfer options to the user operation', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const abi = ['function transfer(address to, uint256 amount) returns (bool)']
        const contract = new Contract(USDT_MAINNET_ADDRESS, abi)
        const expectedData = contract.interface.encodeFunctionData('transfer', [TRANSFER.recipient, TRANSFER.amount])

        const { hash, fee } = await account.transfer({ ...TRANSFER, ...GAS_OVERRIDES })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(createUserOperationMock).toHaveBeenCalledWith(
          [{ to: USDT_MAINNET_ADDRESS, value: 0n, data: expectedData }],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true, ...GAS_OVERRIDES }
        )
      })

      test('should throw if the fee exceeds the transfer max fee configuration', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transferMaxFee: 0n
        })

        const promise = pmAccount.transfer(TRANSFER)

        await expect(promise).rejects.toThrow(MaximumFeeExceededError)
        await expect(promise).rejects.toThrow('Exceeded maximum fee cost for transfer operation.')

        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should allow a fee exactly equal to the transfer max fee configuration', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transferMaxFee: 600_000n
        })

        const { hash, fee } = await pmAccount.transfer(TRANSFER)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(600_000n)
      })

      test('should keep the account transfer max fee when the call sets it to undefined', async () => {
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transferMaxFee: 0n
        })

        const promise = pmAccount.transfer(TRANSFER, { transferMaxFee: undefined })

        await expect(promise).rejects.toThrow(new MaximumFeeExceededError('Exceeded maximum fee cost for transfer operation.'))

        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should throw if the call switches the paymaster token without its own transfer max fee', async () => {
        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...PAYMASTER_TOKEN_CONFIG,
          transferMaxFee: 600_000n
        })

        const promise = pmAccount.transfer(TRANSFER, { paymasterToken: { address: OTHER_PAYMASTER_TOKEN_ADDRESS } })

        await expect(promise).rejects.toThrow(new ValueError("The call options change the payment mode or paymaster token, so they must also set 'transferMaxFee' in the new unit."))

        expect(createPaymasterUserOperationMock).not.toHaveBeenCalled()
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should reuse the quoted transfer, which requests an approval of the token cost plus 20%', async () => {
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP },
          tokenQuote: { tokenCost: 500_000n }
        })

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        await pmAccount.quoteTransfer(TRANSFER)
        const { hash, fee } = await pmAccount.transfer(TRANSFER)

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(600_000n)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledTimes(1)
        expect(createPaymasterUserOperationMock).toHaveBeenCalledWith(
          SafeAccountMock.mock.results[0].value,
          { ...DUMMY_USER_OP },
          new actualAk.HttpTransport(PAYMASTER_TOKEN_CONFIG.bundlerUrl, {}),
          { token: USDT_MAINNET_ADDRESS },
          { entrypoint: actualAk.ENTRYPOINT_V7, approveAmountPercentageMultiplier: 20 }
        )
      })

      test('should re-validate the merged config when a per-call override is provided', async () => {
        await expect(account.transfer(TRANSFER, { isSponsored: false }))
          .rejects.toThrow('Missing required paymaster token configuration fields: paymasterAddress, paymasterToken.')
      })

      test('should reframe AA50 errors surfaced while building the user operation', async () => {
        const paymasterError = new actualAk.AbstractionKitError('SIMULATE_PAYMASTER_VALIDATION', 'AA50: paymaster deposit too low')
        createPaymasterUserOperationMock.mockRejectedValue(paymasterError)

        const pmAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", PAYMASTER_TOKEN_CONFIG)

        const promise = pmAccount.transfer(TRANSFER)

        await expect(promise).rejects.toThrow('Not enough funds on the safe account to repay the paymaster.')
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE, cause: paymasterError })
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })
    })

    describe('approve', () => {
      const SPENDER = '0xa460AEbce0d3A4BecAd8ccf9D6D4861296c503Bd'
      const AMOUNT = 100n

      test('should throw if approving non-zero USDT on mainnet when allowance is non-zero', async () => {
        getAllowanceMock.mockResolvedValue(1n)

        const promise = account.approve({ token: USDT_MAINNET_ADDRESS, spender: SPENDER, amount: AMOUNT })

        await expect(promise).rejects.toThrow(ValueError)
        await expect(promise).rejects.toThrow('USDT requires the current allowance to be reset to 0 before setting a new non-zero value.')

        expect(getAllowanceMock).toHaveBeenCalledWith(USDT_MAINNET_ADDRESS, SPENDER)
      })

      test('should not sign or send a sponsored approval when the paymaster RPC returns no paymaster', async () => {
        getAllowanceMock.mockResolvedValue(0n)
        createPaymasterUserOperationMock.mockResolvedValue({
          userOperation: { ...DUMMY_USER_OP, paymaster: null }
        })

        const promise = account.approve({ token: USDT_MAINNET_ADDRESS, spender: SPENDER, amount: AMOUNT })

        await expect(promise).rejects.toBeInstanceOf(ConfigurationError)
        await expect(promise).rejects.toThrow('The paymaster RPC returned no paymaster for the sponsored user operation.')

        expect(signUserOperationWithSignersMock).not.toHaveBeenCalled()
        expect(sendUserOperationMock).not.toHaveBeenCalled()
      })

      test('should successfully approve a non-zero amount for USDT on mainnet when allowance is zero', async () => {
        getAllowanceMock.mockResolvedValue(0n)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const abi = ['function approve(address spender, uint256 amount) returns (bool)']
        const contract = new Contract(USDT_MAINNET_ADDRESS, abi)
        const expectedData = contract.interface.encodeFunctionData('approve', [SPENDER, AMOUNT])

        const { hash, fee } = await account.approve({ token: USDT_MAINNET_ADDRESS, spender: SPENDER, amount: AMOUNT })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(createUserOperationMock).toHaveBeenCalledWith(
          [{ to: USDT_MAINNET_ADDRESS, value: 0n, data: expectedData }],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true }
        )
      })

      test('should forward the gas overrides set on the approve options to the user operation', async () => {
        getAllowanceMock.mockResolvedValue(0n)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const abi = ['function approve(address spender, uint256 amount) returns (bool)']
        const contract = new Contract(USDT_MAINNET_ADDRESS, abi)
        const expectedData = contract.interface.encodeFunctionData('approve', [SPENDER, AMOUNT])

        const { hash, fee } = await account.approve({ token: USDT_MAINNET_ADDRESS, spender: SPENDER, amount: AMOUNT, ...GAS_OVERRIDES })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(createUserOperationMock).toHaveBeenCalledWith(
          [{ to: USDT_MAINNET_ADDRESS, value: 0n, data: expectedData }],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true, ...GAS_OVERRIDES }
        )
      })

      test('should successfully approve a zero amount for USDT on mainnet when allowance is non-zero', async () => {
        getAllowanceMock.mockResolvedValue(1n)
        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const abi = ['function approve(address spender, uint256 amount) returns (bool)']
        const contract = new Contract(USDT_MAINNET_ADDRESS, abi)
        const expectedData = contract.interface.encodeFunctionData('approve', [SPENDER, 0])

        const { hash, fee } = await account.approve({ token: USDT_MAINNET_ADDRESS, spender: SPENDER, amount: 0 })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(createUserOperationMock).toHaveBeenCalledWith(
          [{ to: USDT_MAINNET_ADDRESS, value: 0n, data: expectedData }],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true }
        )
      })

      test('should approve a token without checking the allowance when the token is not USDT on mainnet', async () => {
        const USDC_MAINNET_ADDRESS = '0xa0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'

        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const abi = ['function approve(address spender, uint256 amount) returns (bool)']
        const contract = new Contract(USDC_MAINNET_ADDRESS, abi)
        const expectedData = contract.interface.encodeFunctionData('approve', [SPENDER, AMOUNT])

        const { hash, fee } = await account.approve({ token: USDC_MAINNET_ADDRESS, spender: SPENDER, amount: AMOUNT })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(getAllowanceMock).not.toHaveBeenCalled()
        expect(createUserOperationMock).toHaveBeenCalledWith(
          [{ to: USDC_MAINNET_ADDRESS, value: 0n, data: expectedData }],
          EIP1193_PROVIDER,
          undefined,
          { skipGasEstimation: true }
        )
      })

      test('should approve USDT without checking the allowance on non-mainnet chains', async () => {
        const POLYGON_PROVIDER = {
          request: jest.fn(async ({ method }) => {
            if (method === 'eth_chainId') return '0x89'
            return null
          })
        }

        sendUserOperationMock.mockResolvedValue(DUMMY_USER_OP_HASH)

        const polygonAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...SPONSORED_CONFIG,
          provider: POLYGON_PROVIDER
        })

        const { hash, fee } = await polygonAccount.approve({ token: USDT_MAINNET_ADDRESS, spender: SPENDER, amount: AMOUNT })

        expect(hash).toBe(DUMMY_USER_OP_HASH)
        expect(fee).toBe(0n)
        expect(getAllowanceMock).not.toHaveBeenCalled()
      })
    })

    describe('bundler auth headers', () => {
      const BUNDLER_HEADERS = { Authorization: 'Bearer bundler-key' }

      test('should wrap the bundler url in a transport carrying the configured headers', async () => {
        getUserOperationReceiptMock.mockResolvedValue(null)

        const headersAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", {
          ...SPONSORED_CONFIG,
          bundlerHeaders: BUNDLER_HEADERS
        })
        const receipt = await headersAccount.getUserOperationReceipt(DUMMY_USER_OP_HASH)
        headersAccount.dispose()

        expect(receipt).toBe(null)
        expect(BundlerMock).toHaveBeenCalledTimes(1)
        const [transport] = BundlerMock.mock.calls[0]
        expect(transport).toBeInstanceOf(actualAk.HttpTransport)
        expect(transport.url).toBe(SPONSORED_CONFIG.bundlerUrl)
        expect(transport.options).toEqual({ headers: BUNDLER_HEADERS })
        expect(getUserOperationReceiptMock).toHaveBeenCalledWith(DUMMY_USER_OP_HASH)
      })

      test('should create the bundler transport without headers when bundlerHeaders is not configured', async () => {
        getUserOperationReceiptMock.mockResolvedValue(null)

        await account.getUserOperationReceipt(DUMMY_USER_OP_HASH)

        expect(BundlerMock).toHaveBeenCalledTimes(1)
        const [transport] = BundlerMock.mock.calls[0]
        expect(transport).toBeInstanceOf(actualAk.HttpTransport)
        expect(transport.url).toBe(SPONSORED_CONFIG.bundlerUrl)
        expect(transport.options).toEqual({})
      })
    })

    describe('toReadOnlyAccount', () => {
      test('should return a read-only copy of the account', async () => {
        const readOnlyAccount = await account.toReadOnlyAccount()

        expect(await readOnlyAccount.getAddress()).toBe(SAFE_ADDRESS)
      })
    })

    describe('dispose', () => {
      test('should dispose the wallet account and erase the private key', () => {
        const disposableAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", SPONSORED_CONFIG)

        disposableAccount.dispose()

        expect(disposableAccount.keyPair.privateKey).toBeNull()
      })

      test('should expose the disposed state', () => {
        const disposableAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", SPONSORED_CONFIG)

        expect(disposableAccount.disposed).toBe(false)

        disposableAccount.dispose()

        expect(disposableAccount.disposed).toBe(true)
      })

      test('should be idempotent', () => {
        const disposableAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", SPONSORED_CONFIG)

        disposableAccount.dispose()

        expect(() => disposableAccount.dispose()).not.toThrow()
        expect(disposableAccount.disposed).toBe(true)
      })

      test('should throw DisposalError from signing methods once disposed', async () => {
        const disposableAccount = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", SPONSORED_CONFIG)

        disposableAccount.dispose()

        const typedData = {
          domain: { name: 'Test', version: '1', chainId: 1 },
          types: { Mail: [{ name: 'contents', type: 'string' }] },
          message: { contents: 'hello' }
        }
        const tx = { to: ACCOUNT.address, value: 0 }

        await expect(disposableAccount.sign('message')).rejects.toThrow(DisposalError)
        await expect(disposableAccount.signTypedData(typedData)).rejects.toThrow(DisposalError)
        await expect(disposableAccount.signTransaction(tx)).rejects.toThrow(DisposalError)
        await expect(disposableAccount.approve({ token: ACCOUNT.address, spender: ACCOUNT.address, amount: 1 })).rejects.toThrow(DisposalError)
        await expect(disposableAccount.sendTransaction(tx)).rejects.toThrow(DisposalError)
        await expect(disposableAccount.transfer({ token: ACCOUNT.address, recipient: ACCOUNT.address, amount: 1 })).rejects.toThrow(DisposalError)
      })
    })

    describe('without a provider', () => {
      const NO_PROVIDER_CONFIG = { ...SPONSORED_CONFIG, provider: undefined }

      let accountWithoutProvider

      beforeEach(() => {
        accountWithoutProvider = new WalletAccountEvmErc4337(SEED_PHRASE, "0'/0/0", NO_PROVIDER_CONFIG)
      })

      afterEach(() => {
        accountWithoutProvider.dispose()
      })

      test('should successfully initialize an account', () => {
        expect(accountWithoutProvider.path).toBe(ACCOUNT.path)
        expect(toHex(accountWithoutProvider.keyPair.publicKey)).toBe(ACCOUNT.keyPair.publicKey)
      })

      test('should throw a provider required error when quoting a transaction', async () => {
        await expect(accountWithoutProvider.quoteSendTransaction({ to: ACCOUNT.address, value: 1 }))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to quote send transaction operations.'))
      })

      test('should throw a provider required error when sending a transaction', async () => {
        await expect(accountWithoutProvider.sendTransaction({ to: ACCOUNT.address, value: 1 }))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to send transactions.'))
      })

      test('should throw a provider required error when quoting a transfer', async () => {
        await expect(accountWithoutProvider.quoteTransfer({ token: USDT_MAINNET_ADDRESS, recipient: ACCOUNT.address, amount: 1 }))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to quote transfer operations.'))
      })

      test('should throw a provider required error when transferring tokens', async () => {
        await expect(accountWithoutProvider.transfer({ token: USDT_MAINNET_ADDRESS, recipient: ACCOUNT.address, amount: 1 }))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to transfer tokens.'))
      })

      test('should throw a provider required error when approving funds', async () => {
        await expect(accountWithoutProvider.approve({ token: USDT_MAINNET_ADDRESS, spender: ACCOUNT.address, amount: 1 }))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to approve funds.'))
      })

      const NO_PROVIDER_TYPED_DATA = {
        domain: { name: 'TestApp', version: '1', chainId: 1, verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC' },
        types: { Mail: [{ name: 'contents', type: 'string' }] },
        message: { contents: 'Hello, Bob!' }
      }

      test('should throw a provider required error when signing a message', async () => {
        await expect(accountWithoutProvider.sign('Hello, world!'))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to sign messages.'))
      })

      test('should throw a provider required error when signing typed data', async () => {
        await expect(accountWithoutProvider.signTypedData(NO_PROVIDER_TYPED_DATA))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to sign typed data.'))
      })

      test('should throw a provider required error when verifying a message', async () => {
        await expect(accountWithoutProvider.verify('Hello, world!', '0x' + '11'.repeat(65)))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to verify messages.'))
      })

      test('should throw a provider required error when verifying typed data', async () => {
        await expect(accountWithoutProvider.verifyTypedData(NO_PROVIDER_TYPED_DATA, '0x' + '11'.repeat(65)))
          .rejects.toThrow(new ProviderRequiredError('The wallet must be connected to a provider to verify typed data.'))
      })
    })

  })
})
