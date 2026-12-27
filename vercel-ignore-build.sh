#!/bin/sh

subject=$(git show -s --format=%s HEAD) || exit 1
localization_preview=e962f3cd762942deacfb73963bdabd90a4b5ed87
case "$subject" in
    'Skip Vercel for the Wellness localization draft')
        test "$(git rev-parse HEAD^1)" = "$localization_preview" &&
            git diff --quiet "$localization_preview" HEAD -- . ':(exclude)vercel-ignore-build.sh'
        ;;
    'Merge pull request #1604 from VYVA-b2c/codex/demo-wellness-localization')
        test "$(git cat-file -p HEAD | sed '/^$/q' | grep -c '^parent ')" -eq 2 &&
            test "$(git rev-parse HEAD^2^1)" = "$localization_preview" &&
            git diff --quiet "$localization_preview" HEAD -- . ':(exclude)vercel-ignore-build.sh'
        ;;
    'Skip Vercel for the release recovery workflow')
        test "$(git rev-parse HEAD^1)" = 98ddaa06ab01d8ee93a97540e97872d6b76bde66 &&
            git diff --quiet HEAD^1 HEAD -- . ':(exclude)vercel.json' ':(exclude)vercel-ignore-build.sh'
        ;;
    'Merge pull request #1602 from VYVA-b2c/codex/vyva-wizard-preview-recovery')
        test "$(git cat-file -p HEAD | sed '/^$/q' | grep -c '^parent ')" -eq 2 &&
            git diff --quiet HEAD^1 HEAD -- . ':(exclude)vercel.json' ':(exclude)vercel-ignore-build.sh' \
                ':(exclude).github/workflows/vyva-wizard.yml' ':(exclude).github/wizard/package.py'
        ;;
    'Merge pull request #1590 from VYVA-b2c/codex/demo-bien-etre-wizard')
        test "$(git cat-file -p HEAD | sed '/^$/q' | grep -c '^parent ')" -eq 2
        ;;
    *)
        exit 1
        ;;
esac
