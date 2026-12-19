# State: what is settled, and what is open

Written 19 Dec 2026, after the two-account full review on build 1.0.165.

## Settled

- A reading that falls back to the app's own AI finishes. Before 1.0.165 the guard
  compared the plan's placeholder word (`shared`) with the model the pool actually
  answered with, rejected every such answer, and stopped the review. Account A read
  3 of 10 parts on 1.0.164 and 10 of 10 on 1.0.165; account B read 10 of 10.
- The app's AI is pinned by provider. Whatever its pool serves joins the review, and
  the model that answered is recorded with each part.
- A message never blames a provider for a guard, a mismatch or a cut-off call.

## Open: 80 against 69 is not an account difference

The two accounts read the same paper, 9,206 words and 69 references, on the same
build, each with its own key first in the order and the app's AI second:

- Account A (key 4): 10 of 10 parts, 80 suggestions.
- Account B (key 5): 10 of 10 parts, 69 suggestions.

Those numbers must not be read as the account system being non-deterministic, and
they are not a difference between the two keys. Neither reading was answered by one
model. Account A's calls came from four model names across two families
(gemini-3.5-flash, gemini-3.5-flash-lite, gemini-flash-latest, and Groq's
openai/gpt-oss-20b and -120b); account B's came from two (gemini-3.5-flash-lite and
openai/gpt-oss-20b). Both readings are assemblies of several models' readings, so how
many suggestions come back depends on which model happened to read which part.

The rule "one review, one model" still holds where a provider names its model (a
Gemini or Groq key). It does not hold for the app's own pool, which chooses per
request. That is the open question, and it is a product decision, not a bug:

1. Pin one model for the app's AI and accept a smaller, slower pool, so a number
   means the same thing twice; or
2. Accept that a reading made by the pool is a mix, and stop presenting its count as
   a measure of the paper.

Until that is decided, the counts are what they are, and nobody should compare two
of them as if the same paper had been read the same way.
