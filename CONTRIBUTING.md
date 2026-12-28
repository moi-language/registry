# Contributing to Moi · registry

Follow the [community code of conduct](https://github.com/moi-language/.github/blob/main/CODE_OF_CONDUCT.md).
Keep existing copyright and license notices. Submit contributions under the terms in [LICENSE](LICENSE).

Sign every commit with a [verified key](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits). Use `git commit -S` and verify the signature on GitHub before requesting review. A squash merge can still be blocked by unsigned commits.

Open an issue before implementation. Fork the repository, branch from the latest default branch and link your pull request to the issue. Include a regression test for behavioral changes. Run the following commands from the repository root with the tools specified in the [PR workflow](.github/workflows/contributions.yml).

```sh
bash test-r2.sh
```

A maintainer reviews the diff, including workflow edits, dependency sources, checksums and generated files. Check the latest revision and resolve discussions before squash merging through GitHub with a verified signature. Never run untrusted contributions with release credentials. Review bot suggestions independently. Never grant bots merge authority.

Report suspected vulnerabilities privately via [Security Advisories](https://github.com/moi-language/registry/security/advisories/new). Include the affected revision, impact and minimal reproduction without live credentials. Follow the [security policy](https://github.com/moi-language/.github/blob/main/SECURITY.md).
