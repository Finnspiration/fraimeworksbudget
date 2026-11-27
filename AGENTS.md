# Architecture rules

- Offer feed credentials and outbound feed requests stay inside `tilbud-feed`; the browser receives validated offer data only, preventing credential exposure.
- Offer allocation and scenario probabilities are pure functions in the budget calculation modules; persisted known-job rows keep selection/link state so reloading cannot resurrect removed offers.
- Guide mutations share the existing serialized regeneration queue and target draft budgets only, preserving manual overrides and approved historical budgets.