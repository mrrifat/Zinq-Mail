# Description

Version 2 of the Zinq Mail template (`zinqmail.com.mail.json`, merged in #3785). Changes:

- Group `mail`: new apex TXT `zinq-verification=%verify%` (Prefix conflict matching) so the customer's Zinq account can confirm domain ownership. DMARC now starts at `p=none` with aggregate reports to `dmarc-reports@zinqmail.com` (authorized by `*._report._dmarc.zinqmail.com` TXT `v=DMARC1`).
- Group `apps`: adds RFC 8314 `_submissions._tcp` (465) SRV, and `autoconfig` / `autodiscover` CNAMEs to mail.zinqmail.com so Thunderbird and Outlook find the settings. TLS for those names is issued on demand for verified customer domains only.
- `syncRedirectDomain` set to zinqmail.com.
- Version bumped to 2.

## Type of change

- [ ] New template
- [ ] Bug fix (non-breaking change which fixes an issue in the template)
- [x] New feature (non-breaking change which adds functionality to the template)
- [ ] Breaking change (fix or feature that would cause existing template behavior to be not backward compatible)

# How Has This Been Tested?

- [x] Template functionality checked using [Online Editor](https://domainconnect.paulonet.eu/dc/free/templateedit)
- [x] Template file name follows the pattern `<providerId>.<serviceId>.json`
- [x] resource URL provided with `logoUrl` is actually served by a webserver

# Checklist of common problems

- [x] `syncPubKeyDomain` is set (zinqmail.com; key published at `_dck1.zinqmail.com`)
- [x] `warnPhishing` is **not** set alongside `syncPubKeyDomain`
- [x] `syncRedirectDomain` is set whenever the template uses `redirect_uri` in the synchronous flow
- [x] no TXT record contains SPF content — `SPFM` is used
- [x] `txtConflictMatchingMode` is set on every TXT record that must be unique (DKIM keys, DMARC, verification TXT uses Prefix)
- [x] no variable is used as a bare full record value unless necessary — exception: `pointsTo` of the two relay DKIM CNAMEs (`%mgctarget1%`, `%mgctarget2%`), assigned per domain by the relay. Requests are signed.
- [x] no bare variable is used as the full `host` label — all DKIM hosts are `%selector%._domainkey`
- [x] no variable is used in the `host` field to create a subdomain
- [x] `%host%` does not appear explicitly in any `host` attribute
- [x] `essential` is set to `OnApply` on DMARC

## Online Editor test results

**Editor test link(s):**
[Test zinqmail.com/mail example.com/@](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIAL5RHWsC%2F%2B1YC0%2FbOhT%2BK1YkpE1rQ5M%2BoJkqEVrGKm7ZKDBNm1BlHDf4NomD7RQ6xP3t9zhNm7QUKOw%2BNqkSCo59%2FJ3v2OeV3hmKhnGAFTWcOyMWfMw8Krqe4Rg%2FWHQdYhaYhIdGab52jEOQNb7BKurBMixJKsaM0HRXuDC1LIyoXkdXXCoW%2BSA3pkIyHhmOXTIC7vNzEYD8lVKxdLa3ixS2GeFRuW7ZZpzu9KgkgsUq3W30KaFsTDP8IRdowhOBPA7vEcIK5RRw5CFJ4cEUksyPqIfenH7%2BUEKdo24Pnj23335bQqBtyESI1BWdwcxhUzBMCE8iVUoBA6pQqhrHsQR4pfeFkgZjKlESozc4UTyF9GEDjD0mCQfrS%2Bi0%2F%2BWtqY8CC4YvA9pZMMwbMQ2zrf%2BP6MSZ6tZUQUtAiQJOmkCcXAaMIBAxEcCy4Uw0457OMYI1LFJ8RCMThb5GDv0UVx8J3MkU%2Buzr2RQq9AnIWCBEFBY%2BVVYpm7PzOXtpd%2FvY7R1IbZOcRGQ%2F4GRkOEMcSDqd%2BZxcHtFJJyX20NG0RJ96TIBxj8loB%2BrT6wSEvDk0bODCk4bz%2Fc7wBU%2FiokOqSaw9sfc12w3jPe3VnEVKnvFM0Hzg9IwLpiaGY1UAQ4FzVhuVyn3pcQ3gSr1FHTIe9pOAAjEDOw%2B0IBaRIPFouuInkcmFbzylAO4mx9%2FK%2FGPLHEwvGm5NBwdWGFbHLX0f1ns0agmJ36O4tZX50ZZRMAeGt6oNzgkepHpYkSu4yh73tDY3CNZnM%2FBCLMiCfh1NltYc8Yi%2BRyLBLQ2guJPKlgWNuVByb%2Bng1%2BZWMqgE51MM68TxKXLjOJisz3gvJ6sZlIth0tqaBtLaZ%2FVZ0CG7NVaKZGur1Cyz9WH7Y9edhuzqy87vOI3on7lhn0SQuK2cRBrRCzTStLBEpBBMW3nCWCCyUpH9nCJ7HUX2E4p0Vi6EaP8LvETT2rSXVyvtwcXcPK16Om9r3xooEi%2BkBDjVG8r8KyBqaU4CBrVaFdSkfKZqzccc%2B7UEWYhT0ZcyazaLzFYlu5%2BmJpPLkMm0nr%2BcX31357%2Fj95oDrDXq%2FwTBJQ%2FP%2B4Lnq9Fr8Yv%2BvK6Gi%2FuS8QNS9iCvqheQamb1mN5iaBtpoRzDJIxSVgOWys%2Fy7iyhFdLKPPABM8YCh1K3nzP07wvwFzP874YepxrWR8%2Fqo96gbZ1N6TwCU71ud7%2F7p3u874%2Bur0bssHlT2XdPDj647qe2e7Lr6vW2fwTjA1dRIHGRtqxQFPTuimVXa%2FXGzm4TXxKPDpfftXSasLWwDFU8nZjrPhz23Mph%2B%2FT68LR7We2cHIDuc9etHR67nfY%2BOzna9086M7VZytU7Y29kZVNZjp3NFtKkCRxMbapZbCzmQHa2xV4Ams8%2BDwT%2BAc0zF3Sgm2isEgHep0QCjViYBIoN8A3OpzwywLoygztJWAU10KQVe7JCxGb17En%2FXG7NBh7RHsR0PNhe0yNetVbGu3WvXKvCA9dpo7xbt6u7pEm8odcsfNCs%2BthZ8UWT%2B3ix4XCDGzyRxr2OyIWC%2FdCecQsaQQut2QKiv3Da3aQWg8G%2FsI0ad83288XxtnDlv%2BoB%2FCtt7%2F9l7LyFXsOlH%2Fayz6bE3%2BJCda5%2Busd%2BSfL%2BVU2edQqZ0Uv1Izd6rcLy%2BxhpP2ak%2FZsZeVGClmxTRjdldFNGN2V0U0Y3ZXRTRl9VRuEDWOIx9QZYi9kVu1G2bPg7s6pOvepUbLNq2Tt2412l4lQqmj2449TeO%2FgKLn7%2FGtc9eX67czP68u7rLW5%2F6H3zGrfXnS7hfyQNS%2F%2F2ZDe%2B8crHybvwvGXc%2Fw1JiYqhfhsAAA%3D%3D)
[Test zinqmail.com/mail example.com/sub (with apps group)](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIAMhRHWsC%2F%2B1ZDU8iORj%2BK5NJTHZzMDIDuIIhcQTXuC6uou7tuSGkdMrYY75sOyga77ff284AM4iCu5s7zZIYhfb9eN726fsR73VB%2FMhDguj1ez1i4Yg6hB06el2%2Fo8G1j6hn4NDXC9O9Y%2BSDrH4Ju1obtmGLEzaimCgtP7c0L6wRua9dhVzQwAW5EWGchoFetwq6F7rhBfNA%2FkqIiNc3N7MQNikOg2LVtIxIaTqEY0YjobT1DsGEjkhqfxAybRzGTHNC%2BB5oSGgzCChwNE7gFxUap25AHO3d2cnHgtY6OmzD77bdab4vaOBtQJmviSsyMTM1q4whjMM4EAVl0CNCU65RFHEwL6Sez4k3IlyLI%2B0dikWoTLqgAJ8dynEI0Re0s87X94Y8CsQo6nuklQvMGVJpZlP%2BHZJxPfEtoYIXj2ABmCSAKO57FGsgYmhglg4moil2tUYxkmY1EQ5JYGi%2BKy37rrIrjwTuJDF9%2Fu08MeW7GGRMEMICMZcIs5CuWbM1a067eWy397mMiY8DvOeFeKjXB8jjJFk5iftHZNxSwB4TTUp0iEMZBPeUjCRQh1zHIORMTYNCyByu17%2Ff6y4L4yhLSDGOJBPb31Jt%2BLwrWR3SQPDzMBU0HpGehoyKsV43S2BDADnLW6XSQ%2BFpD0Cldt4Hjwad2CMATEf1R140GmAvdojacePACJmrP%2BcA7mZmfyPlx4bRSy4abk0%2BDiQQ7I4a8j7MHW3YYBztaFFjI%2BXRhp4JBz7eiiaQExgk2kjgK7jKduhIb7bnrY6m5%2FiI4Zx%2F%2BZpM6TkIA7KjsRg1pAER1pVskZEoZILvzh38ytgKOuFAPkGRTBxfAjuKvPHqiHdnYCWCYvaZNDaSh7TyWZ0wMqC3%2BkKRdG%2BRm3m0Lqg%2Fdd3qyS6%2B7Nkdqxf9Mzfs4gAStzkDoV50DoZKC3NAMo9pY5YwckAWOrKWObJWcWQ940hm5cwT7XyFL0FSm3Zn1UoyOJubk6on87bkVk%2FgKJcS4FRvCHWvAKgpMTH4UKmUwY3Ck7g1niL2jwKkPlKiL0VWq2WRLUp2Pw2Nx32fclXPX46vuv3hv8P3IwdY2ar%2BCoBzDJ%2F1Bcur0Y%2Faz%2FJ5VQ%2Fdh4J%2BBym7N6uqXUg1k3pMbhG0jSRTjmERzhe%2BKGA9qlQmqXeS0zKZJfP2VQBgPUIM%2BVw2ohM%2F33OOuhNP35WrburrxX7Smin1ZPyTJZlbYKl9eLh3%2BLd9vOcOr6%2BG9KB2U9qzT%2Fc%2F2vaXpn26bcv9pnsEn%2FdtQQBOV7WxUCikdsm0ypXq1oftGupjhwzmv0tplcRVFL6IkoWp74NB2y4dNM%2BuD84O%2B%2BXW6T74vrDtysGx3Wru0dOjPfe0NXGbpmGpGTlDM11K8%2B5kNZM6DcBgyFCNbLMxNWSlKlbO0HR1uSHgDDTUISM92VgjETNgpGAxNGd%2B7AnaQzdotuTgHpLVGijGYRfcQOOW7dPSV5zQKq1yz7J2vmHrOViyicpXgqvE7JdxpVi1kFmslGu14rZVQkWnhqrWVvVDv0ZKmTFn0Qi0YM7JMT%2FbidjeDRpz%2FUE%2B1VwlXxTUqAE9oqmt2B1q%2FyDV%2BKiwIerXHag0nWXOXODzDeqLX1%2Fu%2Bl%2FxOSS98aPwf74%2F%2Fh9jnrbbK7H8cee7NFm%2BlcuVifxJkme4vXp2f8WRTzqMNPb5GpOLfaUC9KZitZ6L1XrLseZa51xkz80xuUY66aOfG6eWDk9v5UyWNiJPH8pshFs6sP0GpzE3NS6dEX%2BrI%2BGrjaWvOmnORlzjJQf06mOa5LU3F1W3ALP8etZaz1rrWWs9a61nrfWstZ611rPWetZaz1rrWWs9a61nrV87a3VBEY2I00NS0ipZW0XTgp9zs1yvluumZZQqFXO7%2BkepVC9JCLIlSeK7f4AYMv9J0%2Fv%2BX8cnx7efMP8T3zUF%2FlruxAEZB2jz893FQcs5G1xwdPn58vZ22NAf%2FgX8RNzn3CcAAA%3D%3D)

Note: the optional `apps` group (SRV records with `name: "@"`) is tested with host `sub`. With an empty host the editor rejects any apex SRV record ("Invalid data for SRV host: __tcp.@"), so the apex test runs without that group.
