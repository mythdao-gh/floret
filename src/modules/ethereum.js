// ethereum chain module — takes a secp256k1 SubkeyHandle (m/44'/60'/0'/0/0)
// and exposes address/sign/send semantics. The module is a plain factory over
// granted capabilities; it never sees the root mnemonic.
import { Wallet, ethers } from "ethers";

export const ETH_PATH = "m/44'/60'/0'/0/0";

/**
 * @param {object} caps granted capabilities: { subkey: SubkeyHandle, provider?: ethers.Provider }
 */
export function ethereumModule(caps) {
  const wallet = new Wallet(
        ethers.hexlify(caps.subkey.privateKey),
        caps.provider ?? null,
      );
  return {
    chain: "ethereum",
    get address() { return wallet.address; },
    /** personal_sign (EIP-191) a UTF-8 message. */
    signMessage(message) { return wallet.signMessage(message); },
    /** Raw 32-byte digest signature (eth_sign), no EIP-191 prefix. */
    signDigest(digest) { return wallet.signingKey.sign(digest).serialized; },
    /** EIP-712 typed data. */
    signTypedData(domain, types, message) { return wallet.signTypedData(domain, types, message); },
    /** Sign (not send) a transaction — offline-capable (the hostkey model). */
    signTransaction(tx) { return wallet.signTransaction(tx); },
    /** Send via the granted provider capability. */
    async sendTransaction(tx) {
      if (!caps.provider) throw new Error("no provider capability granted");
      const resp = await wallet.sendTransaction(tx);
      await resp.wait();
      return resp.hash;
    },
  };
}
