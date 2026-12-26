# SPEC-module-ethereum — the Ethereum chain module + EIP-1193/6963 host modules

Self-contained: reimplement the Ethereum slice of floret from this doc alone.

## Chain module — `ethereumModule(caps)`

Caps: `{ subkey: SubkeyHandle (secp256k1, path m/44'/60'/0'/0/0), provider? }`.
Returns `{ chain: "ethereum", address, signMessage, signTypedData, signTransaction, sendTransaction }`.

- `address` — the EIP-55 address of the subkey (hardhat mnemonic `test…junk` → `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`).
- `signMessage(msg)` — EIP-191 personal_sign; `verifyMessage(msg, sig) == address`.
- `signTypedData(domain, types, message)` — EIP-712.
- `signTransaction(tx)` — offline signing, returns the serialized blob (works without a provider; the hostkey offline model).
- `sendTransaction(tx)` — requires the provider capability; returns the mined tx hash.

## Transactions interface — `transactionsModule(caps)`

Caps: `{ chain, txtx? }`. `build(tx, ctx)` runs the txtx pipeline if granted; `sign` returns the rewritten form (userop/safe/erc8009) for later submission, else the signed serialized tx; `send` builds then sends.

## EIP-1193 host module — `eip1193Module({chain, chainId, txtx?})`

`request({method, params})`:
- `eth_accounts`/`eth_requestAccounts` → `[chain.address]`
- `eth_chainId` → `0x${chainId.toString(16)}`; `net_version` → decimal string
- `personal_sign` `[data, address]` → sig (address must equal chain.address, else 4001)
- `eth_sign` `[address, data]` → message sig (same signer as personal_sign)
- `eth_signTypedData` `[address, typed]` / `eth_signTypedData_v3` / `_v4` → EIP-712 sig
- `eth_signTransaction` `[tx]` → runs the txtx pipeline (if granted) then signs offline
- `eth_sendTransaction` `[tx]` → runs the txtx pipeline (if granted) then sends
- anything else → error code 4200 "unsupported method"

## User-activation gate (host-enforced)

Signing and sending methods (the first eight above, plus `wallet_sendCalls` and
the execution-permission grant/revoke calls) are *gated by the host*, not by
this module: see SPEC-link.md "User-activation gate". A gated request without
page-edge activation is refused with 4100 before dispatch. Reads are never gated;
`wallet_redeemDelegation` (ERC-7710 under a verified on-chain grant) is the one
ungated signing path and is handled by the host, not this module.

## EIP-6963 host module — `eip6963Module({provider, info})`

`announce(target)`: dispatches `eip6963:announceProvider` with `{info, provider}`, and re-announces on `eip6963:requestProvider`; returns an unsubscribe. DOM-guarded (no-ops outside a browser/shim).
