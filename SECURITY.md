# Security

## Reporting a problem

Please report a security problem privately through GitHub: open the **Security** tab of this repo and choose **Report a vulnerability** (GitHub private vulnerability reporting). Do not open a public issue.

You will get an answer within 7 days. A fix is released as a patch version with a note in `CHANGELOG.md`.

## What counts

- A way to read or change another person's tasks.
- A prompt or message that makes the chatbot run an action the person did not ask for, or reveal the model provider key.
- A secret, key or personal data in the repo or its history.
- An unsafe default in the API, such as an open route that changes data.

## Secrets

The model provider key is read from the environment only. It is never committed, and the tests never call a real model.

## Supported versions

Only the latest release gets fixes.
