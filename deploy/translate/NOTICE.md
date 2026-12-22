# Translation model notices

Zinq uses OPUS-MT models from Helsinki-NLP and the English–Bengali fine-tune by shhossain. We convert the listed weights to CTranslate2 int8 for inference; this is a format/quantisation change, not a new training run. Model cards and any supplied licence/notice files are copied alongside the converted weights.

The main translation uses Hy-MT3 1.8B by Tencent (Q4_K_M GGUF, unmodified), run with llama.cpp.

Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0
CC-BY-4.0: https://creativecommons.org/licenses/by/4.0/

The following model-card licences were checked on 14 December 2026. Model revision IDs are pinned in `models.json`. Adding or changing a model requires a fresh licence and language-quality review. These notices are not a legal opinion.

| Model / source | Licence | Revision |
| --- | --- | --- |
| [tencent/Hy-MT3-1.8B-GGUF](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/blob/02969629feae5b30a9c084179517a5de188f8862/LICENSE.txt) (checked 22 December 2026) | apache-2.0 | `02969629feae5b30a9c084179517a5de188f8862` |
| [Helsinki-NLP/opus-mt-ROMANCE-en](https://huggingface.co/Helsinki-NLP/opus-mt-ROMANCE-en/blob/e9ca9975e3972afd80732f08ce01d3a1339f47f8/README.md) | apache-2.0 | `e9ca9975e3972afd80732f08ce01d3a1339f47f8` |
| [Helsinki-NLP/opus-mt-ar-en](https://huggingface.co/Helsinki-NLP/opus-mt-ar-en/blob/c5b2a50db78d6be98ae207223f8d4f63bc7a0ff1/README.md) | apache-2.0 | `c5b2a50db78d6be98ae207223f8d4f63bc7a0ff1` |
| [Helsinki-NLP/opus-mt-bn-en](https://huggingface.co/Helsinki-NLP/opus-mt-bn-en/blob/098d427088fba65d683639e91742c783cc7c1434/README.md) | apache-2.0 | `098d427088fba65d683639e91742c783cc7c1434` |
| [Helsinki-NLP/opus-mt-de-en](https://huggingface.co/Helsinki-NLP/opus-mt-de-en/blob/1a922f3b32a8e809e17a47d4b32142d8105924e5/README.md) | apache-2.0 | `1a922f3b32a8e809e17a47d4b32142d8105924e5` |
| [Helsinki-NLP/opus-mt-en-ar](https://huggingface.co/Helsinki-NLP/opus-mt-en-ar/blob/03087980e8ce753d64b3248ed0a912444545b840/README.md) | apache-2.0 | `03087980e8ce753d64b3248ed0a912444545b840` |
| [Helsinki-NLP/opus-mt-en-de](https://huggingface.co/Helsinki-NLP/opus-mt-en-de/blob/6183067f769a302e3861815543b9f312c71b0ca4/README.md) | cc-by-4.0 | `6183067f769a302e3861815543b9f312c71b0ca4` |
| [Helsinki-NLP/opus-mt-en-es](https://huggingface.co/Helsinki-NLP/opus-mt-en-es/blob/5bc4493d463cf000c1f0b50f8d56886a392ed4ab/README.md) | apache-2.0 | `5bc4493d463cf000c1f0b50f8d56886a392ed4ab` |
| [Helsinki-NLP/opus-mt-en-fr](https://huggingface.co/Helsinki-NLP/opus-mt-en-fr/blob/dd7f6540a7a48a7f4db59e5c0b9c42c8eea67f18/README.md) | apache-2.0 | `dd7f6540a7a48a7f4db59e5c0b9c42c8eea67f18` |
| [Helsinki-NLP/opus-mt-en-hi](https://huggingface.co/Helsinki-NLP/opus-mt-en-hi/blob/75d7f7c9232b2891c7d65fe4ef635616c72be867/README.md) | apache-2.0 | `75d7f7c9232b2891c7d65fe4ef635616c72be867` |
| [Helsinki-NLP/opus-mt-en-it](https://huggingface.co/Helsinki-NLP/opus-mt-en-it/blob/be5a254d936f1a8c8da080406ca582a6615e6658/README.md) | apache-2.0 | `be5a254d936f1a8c8da080406ca582a6615e6658` |
| [Helsinki-NLP/opus-mt-en-zh](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh/blob/408d9bc410a388e1d9aef112a2daba955b945255/README.md) | apache-2.0 | `408d9bc410a388e1d9aef112a2daba955b945255` |
| [Helsinki-NLP/opus-mt-es-en](https://huggingface.co/Helsinki-NLP/opus-mt-es-en/blob/c96e2c5399ebfae4fc43d9669556b9afa74bb69d/README.md) | apache-2.0 | `c96e2c5399ebfae4fc43d9669556b9afa74bb69d` |
| [Helsinki-NLP/opus-mt-fr-en](https://huggingface.co/Helsinki-NLP/opus-mt-fr-en/blob/c4aed37b318c763fd177aa449b44e3b783cc6c02/README.md) | apache-2.0 | `c4aed37b318c763fd177aa449b44e3b783cc6c02` |
| [Helsinki-NLP/opus-mt-hi-en](https://huggingface.co/Helsinki-NLP/opus-mt-hi-en/blob/a7d96a16729f812578bd55e7366147beda625d86/README.md) | apache-2.0 | `a7d96a16729f812578bd55e7366147beda625d86` |
| [Helsinki-NLP/opus-mt-it-en](https://huggingface.co/Helsinki-NLP/opus-mt-it-en/blob/42556a0848fc726f4d27399f20b19ff6f01afe11/README.md) | apache-2.0 | `42556a0848fc726f4d27399f20b19ff6f01afe11` |
| [Helsinki-NLP/opus-mt-tc-big-en-pt](https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-pt/blob/9f2863d807ecf91a374bdbecb8d01e402e90622e/README.md) | cc-by-4.0 | `9f2863d807ecf91a374bdbecb8d01e402e90622e` |
| [Helsinki-NLP/opus-mt-zh-en](https://huggingface.co/Helsinki-NLP/opus-mt-zh-en/blob/cf109095479db38d6df799875e34039d4938aaa6/README.md) | cc-by-4.0 | `cf109095479db38d6df799875e34039d4938aaa6` |
| [shhossain/opus-mt-en-to-bn](https://huggingface.co/shhossain/opus-mt-en-to-bn/blob/c746a1500332b7964cbcd0b6f363b8ab2d8b1186/README.md) | apache-2.0 | `c746a1500332b7964cbcd0b6f363b8ab2d8b1186` |
| [Helsinki-NLP/opus-mt-en-id](https://huggingface.co/Helsinki-NLP/opus-mt-en-id/blob/6e4c52d61a6b16fe3509b0267cbfec65011b860b/README.md) (checked 22 December 2026) | apache-2.0 | `6e4c52d61a6b16fe3509b0267cbfec65011b860b` |
| [Helsinki-NLP/opus-mt-en-nl](https://huggingface.co/Helsinki-NLP/opus-mt-en-nl/blob/8aad73b34ff36c090e7fc8a2eb7e2e7cca235d31/README.md) (checked 22 December 2026) | apache-2.0 | `8aad73b34ff36c090e7fc8a2eb7e2e7cca235d31` |
| [Helsinki-NLP/opus-mt-en-ru](https://huggingface.co/Helsinki-NLP/opus-mt-en-ru/blob/bb09c99d180016eac6819df3dae68edb1690fdee/README.md) (checked 22 December 2026) | apache-2.0 | `bb09c99d180016eac6819df3dae68edb1690fdee` |
| [Helsinki-NLP/opus-mt-en-sla](https://huggingface.co/Helsinki-NLP/opus-mt-en-sla/blob/0bc26914f2f82c3dd5b235e420aa2c711a5ed3d8/README.md) (checked 22 December 2026) | apache-2.0 | `0bc26914f2f82c3dd5b235e420aa2c711a5ed3d8` |
| [Helsinki-NLP/opus-mt-en-vi](https://huggingface.co/Helsinki-NLP/opus-mt-en-vi/blob/989c9fb9ec63987901022baf0182dcec3e149be6/README.md) (checked 22 December 2026) | apache-2.0 | `989c9fb9ec63987901022baf0182dcec3e149be6` |
| [Helsinki-NLP/opus-mt-id-en](https://huggingface.co/Helsinki-NLP/opus-mt-id-en/blob/9a7f1b0d0dfe0a92ba691030b01d6f23f966e7ec/README.md) (checked 22 December 2026) | apache-2.0 | `9a7f1b0d0dfe0a92ba691030b01d6f23f966e7ec` |
| [Helsinki-NLP/opus-mt-ja-en](https://huggingface.co/Helsinki-NLP/opus-mt-ja-en/blob/0770961a39ba6bd66305b149c3f4110bcafca2e6/README.md) (checked 22 December 2026) | apache-2.0 | `0770961a39ba6bd66305b149c3f4110bcafca2e6` |
| [Helsinki-NLP/opus-mt-ko-en](https://huggingface.co/Helsinki-NLP/opus-mt-ko-en/blob/e42d1f41b66194e6d10512f8a27bebc1f4f5097e/README.md) (checked 22 December 2026) | apache-2.0 | `e42d1f41b66194e6d10512f8a27bebc1f4f5097e` |
| [Helsinki-NLP/opus-mt-nl-en](https://huggingface.co/Helsinki-NLP/opus-mt-nl-en/blob/48af999f2c59b10c05ca6e008dcedc07677a9b15/README.md) (checked 22 December 2026) | apache-2.0 | `48af999f2c59b10c05ca6e008dcedc07677a9b15` |
| [Helsinki-NLP/opus-mt-pl-en](https://huggingface.co/Helsinki-NLP/opus-mt-pl-en/blob/7f2bb874fdfb6139f9842b91a9b75c4a6c93401c/README.md) (checked 22 December 2026) | apache-2.0 | `7f2bb874fdfb6139f9842b91a9b75c4a6c93401c` |
| [Helsinki-NLP/opus-mt-ru-en](https://huggingface.co/Helsinki-NLP/opus-mt-ru-en/blob/fbd6dc73284f95536648512cc21d57f19191961a/README.md) (checked 22 December 2026) | cc-by-4.0 | `fbd6dc73284f95536648512cc21d57f19191961a` |
| [Helsinki-NLP/opus-mt-tc-big-en-tr](https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-tr/blob/e539fc16a8a1a0ea5950eb339b595bfcce990e90/README.md) (checked 22 December 2026) | cc-by-4.0 | `e539fc16a8a1a0ea5950eb339b595bfcce990e90` |
| [Helsinki-NLP/opus-mt-tr-en](https://huggingface.co/Helsinki-NLP/opus-mt-tr-en/blob/19c65427cc2af5f191337d4899e0348c4af25902/README.md) (checked 22 December 2026) | apache-2.0 | `19c65427cc2af5f191337d4899e0348c4af25902` |
| [Helsinki-NLP/opus-mt-vi-en](https://huggingface.co/Helsinki-NLP/opus-mt-vi-en/blob/c8d2853e77f5fae31124d993e0b35176b1c8914e/README.md) (checked 22 December 2026) | apache-2.0 | `c8d2853e77f5fae31124d993e0b35176b1c8914e` |
