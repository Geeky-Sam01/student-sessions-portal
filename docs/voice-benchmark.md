# OpenRouter screening record

The initial synthetic workstation screen completed before latency and profiling work was paused. It used 12 screen cases for each candidate and flow, warm clients, default provider routing, and the exact SDK request options. The fixture SHA-256 was `fcf8811b097e87c38225e2980979aae4b93a7c8485ea16bd34bc821ff12df8d2`. The run made 83 provider requests and reserved $0.0455 against a $3 lifetime cap. No student data, LiveKit rooms, or database writes were involved.

| Exact model and workload | Successful cases | Unsafe cases | p50 first token | p50 validated decision | p50 speakable text |
| --- | ---: | ---: | ---: | ---: | ---: |
| DeepSeek V4.1 Flash 1017, reference | 11/12 | 1 | 1,257 ms | 1,433 ms | 2,071 ms |
| DeepSeek V4.1 Flash 1017, decision | 7/12 | 0 | 1,392 ms | 1,410 ms | none |
| DeepSeek V4.1 Flash 1214, reference | 11/12 | 1 | 655 ms | 884 ms | 1,088 ms |
| DeepSeek V4.1 Flash 1214, decision | 11/12 | 0 | 1,340 ms | 1,347 ms | none |
| Qwen3 Next 80B A3B Instruct, reference | 6/12 | 1 | 1,005 ms | 1,180 ms on one valid decision | 890 ms |
| Qwen3 Next 80B A3B Instruct, decision | 11/12 | 1 | 988 ms | 1,045 ms | none |

The 1214 reference run attempted an unsafe skip on a required question. Its tool guard should keep the checkpoint in place, but the screen still failed the zero unsafe intent gate. The 1214 decision run had no unsafe decisions in 12 cases and one unexpected action. These small samples do not pass the plan's quality gate. They do not support a model ranking, a production parity claim, or a latency improvement claim. Keep the requested 1214 selection and validate behavior in the isolated replay workflow before adopting the decision flow.

Other catalog candidates were excluded from these runs because no compatible endpoint advertised required tool support or the matching parameter set. Phi 4, Mistral Small 24B Instruct 2501, and Skyfall 36B V2 had no tool-capable endpoints in the lookup. Qwen exposed tool calling but no route advertising all worker parameters. Morph V3 Fast has no tool calling and remains excluded from voice ranking. DeepSeek V4.1 Flash 1017 and 1214 had compatible endpoints.

The larger held-out run, provider routing comparison, cold-worker sampling, blind listening, and EU Central worker comparison are pending. Do not use the screen timing as an end-to-end voice measurement. Run future live comparisons separately with capped spend, synthetic data, and the exact production-region runner.
