# AGENTS.md

Guidance for AI coding agents working in this repository. See CLAUDE.md for commands and architecture.

## CodeGraph and Graphify

Use CodeGraph and Graphify as complementary tools.

- CodeGraph: Primary tool for code navigation, symbol discovery, dependency tracing, implementation, debugging, refactoring, and change impact analysis.
- Graphify: Primary tool for architectural understanding, documentation, business requirements, and cross-domain project knowledge.

1. Prefer CodeGraph for routine coding tasks.
2. Consult Graphify when broader project context is required.
3. Use both for complex tasks involving architectural or cross-component changes.
4. Avoid querying both tools for equivalent information.
5. Verify graph-derived information against actual source files before modifying code.
6. Ensure relevant indexes are current.
7. Fall back to native search and file-reading tools when graph information is incomplete.
8. Never treat graph output as a substitute for testing or source-code verification.
