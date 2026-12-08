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
[Test zinqmail.com/mail example.com/@](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIAMIeF2sC%2F%2B1Xe2viShT%2FKiEg3MtqmqS21RRho3ZFit3adqFsKTJOxnRuHhNnJrZu6f3s90yMJulj17Jc6IL%2FxPHMOb%2FzPid51CWJkhBJojuPesLZgnqEDz3d0X%2FQeB4hGhqYRXp9c3eGIuDVv8OtNoJruBKELygmmVRUIT1n1oi61%2B6YkDT2gW9BuKAs1h2rrofMZ994CPx3UibC2dsrm7BHMYsbB5ZtJJmkRwTmNJGZtH5BMKELkuPPGNeWLOWax%2BB%2FrCGpFSag2NMEgQeVmqB%2BTDztr8vzL3WtfzocwXPkXvT%2BNpRtiFM0DUm%2FoskLaCRIuKd%2BA7J0VshKFlBDgiXoViqSdBpSrAGLoUW%2Bkoj8jF%2FpBudXIlfXV2sWDDwWMGGJuE%2BkVc9pdkGzn0n3ztzRiVC2imWMuyHDge7MUCjIinKeTk%2FJsp8F4WVGVRYuyDylnHgbMU4w457QnZtH3ecsTcpZlctEpXN0nUvD%2BbMqDUZjKa5Yzmi8qBzKOJVLSLIJGBIyvH9omk%2F1tzVAPkZVHSKZXaQhAcN05LzQotEYh6lHshs%2FjQ3Gff1nCiDuBX4tz2nNmKwKBjKiKgxJBLeLjoq1dawFHS7QsZZ0annua3rJHTg%2ByB6LZ5B1OUIS30GaRsxT2tww3N6aiRchjiv6VUlaSvM8RRzF0DvkWOMp6igYyZwEJCMkJOGfa7O5F7%2FLsLpOBFSVpEi13tfYTZJw%2BdxcHzDeil5W3a%2FHrghZVvy%2FEzAfxzBMrMKIrPgrZmQd9MyQUm3Wit6qGPKqIvtXiuxtFNlVRbdPdf0Hi8mk6LJbiNW6P8kDgllMSu0JRDhlxk1oxr%2BunHVGSnHZWA6YCdRJJNRMX6PfVOBv1%2Fg3ujpnGrZHz%2FtFCaguXJNUIIA0Gg67w3%2Fcs64fzO8COmjfm113fPLFdb%2F23HHLVfc9%2FxTOJ64kYMStQs%2FxRCSTFWGDNpiNXHPQu5wPLofT%2Ff74BNC%2BuW5zcOb2e106Pu36434BlFWBkky8wMpJedrX1FLmDDTFhjLeKI%2BODZCdi9gVoA3110CQcdgxjJOJ2jVIphxKSvIURm2UhpJO0D0qSB6eINV%2BUCACbkENjOHy1I1XC%2FVz0WKvTdxSj1WH78TDqiaoKvTZAZkdtO1Ww2xhq9E8OrIbqHnQbkwxsQ%2FtfTQ17aPS3n%2FtneCVxV9UbXmquOE9Wgr9SbVaZYa89GfRgVFvaVsOee1flI2wzGNw%2BAP7qHC3XDDv7qBKyj9qAH5vsVWH4wdwd7Mp3%2FJXjbKfb8X3zLaPmuL1dsydfjZeC6e3mrt%2FjpP2W07af5iTt3V4B9ltmd2W2W2Z3ZbZbZndlvl%2Ftgx8Pgm0IN4EKTbbtA8blt0wj65syzEt56BptMyWbR9%2BMk3HNJX1UI4rfx%2FhG6r89aTvzV380AquBrTZ%2F0Su28H%2B9%2BCyv%2FDZtOmGwV27bZ43r1HrAbNxR3%2F6D8BNbK3jFAAA)
[Test zinqmail.com/mail example.com/sub](https://domainconnect.paulonet.eu/dc/free/templateedit?token=H4sIANkeF2sC%2F%2B1XbW%2FaSBD%2BK5YlpDsVHNu8JHGEVAMJxyGSQohaXYTQYi%2FOFttrdtckNMr99ps1BmxCWqL7kkp84WV2Z555eWbGflYFDiIfCaxaz2rE6IK4mHVc1VJ%2FkHAeIOJrDg3U4ubsGgVwV%2F0HTpUeHMMRx2xBHJxoBTnR7mUFy3PlgXJBQg%2FuLTDjhIaqZRRVn3r0jvlw%2F0GIiFsnJ1kXTohDw1LVMLUo0XQxdxiJRKKtDrCDyQKn9qeUKUsaM8Wl8D9UkFC2LqDQVTiGDyIUTrwQu8oft1%2Buikqr2%2BnBZ88eNP%2FUpG%2BIETTxcSuH5M5IwLF%2FIr9neGmtLEtdsOpjRwC2hIjiiU8cBa5oSuBJjcBL7ktsCH6lMvw2XF9x4I4BlxyBmIeFUUxl5lZm7mg3r%2B3eJZe%2B8mXoNHzqzFRrinyOV5Iv8aSLl60kCa8rKqswwPOYMOxu1Bh2KHO5at0%2Fqx6jcZStqlhGspy9b6k2%2FP4sqUFJKPiQphe1V8whlBGxhCLrYENAhcs1XX8pvo0A9ejlMXg0HcQ%2BBsdUZL1CUUjo%2BLGLkxMvDjXKPPVnAJD3rf1CWtOCNl4RBioiGYYEgtNFXebauFBmdcbRhRLVC2ntC2omHPj5JJo0nELVRQ8J5wHK1KOuRLN9%2F3Bvxm6AmJPDl5Q0JPI8RgyF0Dv4QmExqkszgloRaAaIC8w%2BF6ZzN3yXY0UVc2CVIEi23k1oR5G%2F3HXXAxtvZS9h9%2F7cbVOWkP%2F%2FJMxzQhgmxtaJhPw5N5IO2nEkw83CtrdyjuwFMn8FZB4CZOaBRi9F9QcN8XjbZSPI1bo%2F8ROCWYwz7QlCHk%2FgT%2BLfmCQqa%2FKsi5JJzcZ5MBsBVQIux%2Foa4D6HMFpD3CcYoxTkcIC0a6SC7MW1SKYDRL1Op9H5bl83vNn8YUba5496w%2B5fXtn2TdPun9nyvOl14felLTD4MZLWU3s8ENFKsLHWnvZsvd28nbdvO5Nyq38J1u5su9K%2BtlvNBul3G16%2FtTWUcEFqRu7MSEVp8dfSTP00NHE06byWHSAbQ2aqYuYMbaS%2FNgR1h01DGR7LjYNEzIBYgsUwcIPYF2SMHtFW5DpjJJsQaMLhFGBgGGdnb7haqytqpK22b%2FJmei0%2FhMeuI4lBJOHPdGOKpmalVD0%2FK5cqSK%2BUJqe1s1K5hstVxzyvls9xZv%2FvezbY8wCQY292wNj%2BI1py9UV2XW6c7AtqUYe5bygHTnzlX5TMsyRsiPpjBypNZ5mzE%2Fju0nl3P%2BXK%2F4HzsNp3r8J%2Fx84DVS0%2FOz9G5Jtd%2BibXYcy9SYFM5Q%2BffR%2B46Os1msa%2BO4FzsR80nn%2BrWM2fxWr%2BfrGOivDoclxLx7V0XEvHtXRcS8e19EHWErygcbTA7hjJm6Zu1kqGWdJPh6Zh6aZlnGp67bR2Wv2k65auywCAn6uQn%2BEtLft%2Bppb%2FPnfnaNJ%2B%2BFS5expUurhapuWJ3%2F9a%2FW6YX92%2Fyv3a8Mrk0eONXVdf%2FgOJWQjgSxUAAA%3D%3D)
