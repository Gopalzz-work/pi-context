# Delegate startup to Pi project settings

Keep ADR 0008's plain Pi extension. On explicit project save, write native overrides for the next start instead of relying only on private runtime filters.
Pi reads project settings from the launch directory, so write them only from a trusted project root. Never change trust or global configuration.
