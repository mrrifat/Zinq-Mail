# Description

Zinq Mail (https://zinqmail.com) is an email hosting service. This template lets a customer point their domain's mail at Zinq in one step: MX to mail.zinqmail.com, SPF (SPFM), our DKIM key, DMARC, and the DKIM key of our outbound relay (Mailgun) as either a TXT key (group `mgtxt`) or one/two CNAMEs (groups `mgcname1`, `mgcname2`), depending on how the relay issued the key for that domain. Group `apps` adds three optional SRV records (RFC 6186 `_imaps._tcp`, `_submission._tcp` to mail.zinqmail.com, and `_autodiscover._tcp` to app.zinqmail.com) so Outlook and phone mail apps configure themselves.

## Type of change

- [x] New template
- [ ] Bug fix (non-breaking change which fixes an issue in the template)
- [ ] New feature (non-breaking change which adds functionality to the template)
- [ ] Breaking change (fix or feature that would cause existing template behavior to be not backward compatible)

# How Has This Been Tested?

- [x] Template functionality checked using [Online Editor](https://domainconnect.paulonet.eu/dc/free/templateedit)
- [x] Template file name follows the pattern `<providerId>.<serviceId>.json`
- [x] resource URL provided with `logoUrl` is actually served by a webserver

# Checklist of common problems

- [x] `syncPubKeyDomain` is set (zinqmail.com; key published at `_dck1.zinqmail.com`)
- [x] `warnPhishing` is **not** set alongside `syncPubKeyDomain`
- [x] `syncRedirectDomain` is set whenever the template uses `redirect_uri` in the synchronous flow (we do not use `redirect_uri`)
- [x] no TXT record contains SPF content — `SPFM` is used
- [x] `txtConflictMatchingMode` is set on every TXT record that must be unique (DKIM keys, DMARC)
- [x] no variable is used as a bare full record value unless necessary — exception: `pointsTo` of the two relay DKIM CNAMEs (`%mgctarget1%`, `%mgctarget2%`). The relay assigns these targets per domain (e.g. `pdk1._domainkey.<id>.dkim.mailgun.org`) and their form is not under our control. Requests are signed.
- [x] no bare variable is used as the full `host` label — all DKIM hosts are `%selector%._domainkey`
- [x] no variable is used in the `host` field to create a subdomain
- [x] `%host%` does not appear explicitly in any `host` attribute
- [x] `essential` is set to `OnApply` on DMARC

## Online Editor test results

**Editor test link(s):**
[Test zinqmail.com/mail example.com/@](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIANPtF2sC%2F%2B1X%2B2%2FiOBD%2BV6JISLc6oEkI5VEhNUC3y1V0F%2Fq41VUVMokJXpLY2A4tW%2FX%2B9huHAIE%2Blqo6qSvxCxh7Ht94vpkxD7rEIQuQxHr9QWeczoiHecfT6%2FpPEk1DRIKiS0M9vzo7RyHI6v%2FAqdaFYzgSmM%2BIixOtcGNrW1jD6lwbUyFJ5IPcDHNBaKTXzbweUJ9e8QDkx1IyUT84yEI4IC6NCmXTKrJE08PC5YTJRFvvYxeTGU7tjyjX5jTmmkfhd6Qhqa0hoMjTBIYPIjVB%2FAh72h8X3z7ntfZZpwufXaff%2BpRPxAIstcQgYkyAktTkGIcCBzMstJiBXv%2F6U1GFgThBwwC3N0B5E6KED9T3BM%2FrCxDKDdgKsCsBpnLD4mFAXA1EilroK43QT%2BQVTLinhcrl98uliAsyJgi5EnEfSzOf7lnrPWtLu3XudE%2BEwirmkdsMqDvR6yMUCLzY%2BRYPz%2FC8ndzX0%2BSrhPXxNCYceys1jl3KPaHXbx50n9OYZQkg50xlvvs91Yb1sWIRJZEUlzQVLD4hGaGcyDnwwQAbEshQOjSMx%2FzLHiB13U0fgo36cYABmI7qT7xoJHKD2MPJiR9HRcp9%2FTUHcO9r%2B7k0p7niYMEtyIgiI5IITmcNddfmkTZpcIGONNbIpbnP6ZlwYHkvWzQaQdZlF0l3DGnqUk95c4JgdzQDL0Tc3fCv2Gsqz9MYcRRBmeEjjceoocxIWmegGSIhMT%2FOjaZe9CZgeR0LYJUkSFXp18hhLJhvw%2FXBxku3l7D7%2BbtbX1lC%2FvdcmO9G0HfMNYiE%2FBswkgraApLhZm5dWxtAnnVk%2FcqRtYsj6xVHqv1kGN%2B%2Fhh%2FRorUer5utIgSKJfWIcCk01kXTltSlKlsD6bKNCoNbvcPEH8uk%2BTLKYWHbJXCT4Fm43S7QdwMkIUpE34qsVssie653vBuaiIchEck4eju%2BcrWyM77bx7z%2Bk0Z4sO6gt1AHy96L7xGMZJxpvbAJqySmAUnkl11hWW0Zzq9YCTYZ9IBQqNG%2BtH6zYf52af9GV%2BvEw%2B7W016oFFSsyy1FctjqdjrNzg%2FnvOlPpuMJOa3dGU2nd%2FLZcb62nF7VUect%2FwzWJ47EAOJWWU%2FtiVCyxcbK2umo6xinrYvp6UVnWGr3TsDalePYp%2BdOu9UkvbOm32uvDSUVrjSZNzHTrbSkl7uZqiyioVtU4IvZsbAyZKUq1oah1e6vDUHG4alBOR6oJweSMQfKSR7DGA3jQJIBukPrLc8dINVagSACTsENjNjsRM0QOG2frzJue7AOPFdxgqj6KGPLtYbDw8IQe9WCbVXtwrBk24VSybBqZW9YsQ8rmeffc0%2FDZ95%2Fa9ZmJ4YT3KG50B9VhW7Mh6fxzBowxk1txwGu%2FYuS8ZREDAF%2F4BiV3R0fD2%2BuoI2Uf9QLeN%2BjZbM5foBwV6%2Bgl%2BJVrez1F89bettHTfHy5ZMGvdVe10Hv1Hd%2FnyCtl4K0frMgb%2FPwBtlPmf2U2U%2BZ%2FZTZT5n9lPl%2Fpgz8fRJohr0BUmKWYR0WTKtgVC9Ns26X61apWLFNu1r%2B0zDqhqHQAx0X8T7Af6jsvyfdxPesJ7gklb948%2Br6mkyDvwnrdA6vSpWzWu%2FHiNu1CRuxL3PR0B%2F%2FAwkXqwLqFgAA)
[Test zinqmail.com/mail example.com/sub (with apps group)](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIAODtF2sC%2F%2B1YbU%2FqSBT%2BK00Tk71ZwLaCIsbEAuplCV5Frrl3DSHDdKiztJ0yM0XRuL99z5QCLSpg%2FKJZviDMnPd5zjlPfNIl8UMPSaJXnvSQszF1CG84ekV%2FpMHIR9QrYObrufndBfJBVv8bbrUWXMOVIHxMMYm1%2FMzRsrBG1L12x4SkgQtyY8IFZYFeMXO6x1z2k3sgfydlKCq7u%2BkQdilmQb5kWoUw1nSIwJyGMtbW2wQTOiaJ%2FQHj2oRFXHMY%2FA40JLVFCChwNEHgg0pNUDcgjvbH9eVZTqs3Gy34bNnt2rdcLOYRqcUGURgKUJKavCO%2BIN6YCC0KQa99862g0kCcor5H6pmgnCFVwrvq75BMKtMglBuw5REsIUzlJoz6HsUaiBQ031UavhvLqzChTlOVzq%2FOTASDjAlCWCLuEmnmkjNrcWYtadcu7NapULGKSYCrHsNDvTJAniDTk8uo3ySTelyvl4%2BvHqxNRhHlxJmrcYIZd4ReuX3SXc6iMA0AOQnVy7d%2BJdrw%2FUShiNFAig5LBAsvQEYZp3ICeDDAhgQw7O0bxnPubQ%2FwdK2sDxEO2pFHIDAdVV540WiAvcgh8Y0bBQXGXX2VA6j7wv5O8qY7hd4UW%2FAiCoxIIrgdH6tam0fa8JgLdKSFxzvJ2%2B%2FoqXTg64OssWAAry5bSOI7eKYWc5Q32%2FM2j6bn%2BIjjjH%2BFXlN5HkWIowDajBxpPELHyoxklRA0fSQk4Sc7g5ETvCuwnE4EoEpSpLr0R2CHoTdZDtcFG29VL0b367VblCwG%2F0cK5uIA5o65CCIGfyaMuIOWAklhc2fRW5lAXnVkrXNkbeLIWuFIjZ8U4ts38COYjtaTxbBVgECRZA4VmMFgnQ5tyTBTr9WTOMx0GFT1nlD3TsbDN2QcvhSLe%2BAmjmfqdrlBPxwg9VEs%2Bt7IDg%2FTkb02Oz4cmoj6PhXxOnp%2FfKXywcbxdZ9z%2BiMLSG8xQbvQB7PZSx4QrGSSGr1wCMHBjzitHo1VZoNh1nAp2KeAGacP1kOYBr5QS37m5zbjqDvzdBu76ia%2B3u0nmY9KT%2BU%2FO1LAh6NWo1Ft%2FGNfVN3h6G5Izw%2Fvjap9dXpm2z9q9lXZVvc1twnfT21JIJyucpLYE74Mpwdza%2BeDlm2c165H59eN%2Fl796hSs%2FbTt4vmFXa9V6VWz6l7VF4birleaoTM0k6OkzWenqU4toD4uqOAL6VUxN2QlKlbG0Px0vSFAAdAPxklP0RAkIw4wlDyC1epHnqQ9dI8WRw7uITVuATQCbsENrN30lk1APQVKMlRX4nB53fYcrPBBVdeULTQo9w%2BsfLlvmfmiUxzky0a5mHdwkQxKfVxyME6RwtcI4yusMIPl9CqxvXs0Efqzat3M4ngtqfExbHhT23C3a%2F%2BieHPFaUPWnztRZTqNnKXEl%2BnFu%2Fsp8%2FyfuA5TZvMi%2FXewG1AtZCfp58h8zprexDqMuTchkHr5zWffJ370GWFKcl%2BewJncNxrPXypXa1Wu1lfONcOzMpmtIpUZ2jVlXau47Vom%2B1VqsnZNv12UBZ9ey57%2FB9VYovBrCftnKEk3B%2Bx%2Fy%2BW2XG7L5bZcbsvltlxuy%2BW2XG7L5b4ml%2BuCIhoTp4eUpGVY%2B3nTyhvljmlWiiXIumCUDosHxT8No2IYqhgw1Ke1enqGHFL%2FCdQ7ZzeTi9GDePx%2BPeTVS9T5XWyW675bn7hNo2jtG%2B3BPjFHpb%2Fk72P9%2BT%2BAcFrFyh0AAA%3D%3D)

Note: the optional `apps` group (SRV records with `name: "@"`) is tested with host `sub`. With an empty host the editor rejects any apex SRV record ("Invalid data for SRV host: __tcp.@", from `is_valid_host_srv` in domainconnectzone), so the apex test runs without that group.
