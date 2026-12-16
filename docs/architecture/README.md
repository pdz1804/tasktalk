# Architecture

Placeholder: the real page is written when the first app code lands (the `pdz-architecture` skill writes it). The planned parts (folders are plain text until they exist), from [decision 0001](../decisions/0001-the-stack.md):

| Part | Folder | Job |
|---|---|---|
| Web app | src/web/ | The chat and the task list the person sees |
| API | src/server/ | Task routes, the chat route that calls the model, storage |
| Shared types | src/shared/ | Types and checks both sides use |
| Migrations | drizzle/ | The database schema over time |

Main flow: the person writes a message, the web app sends it to the API, the API asks the model what to do, applies the task changes to SQLite, and answers with the new list.

Test commands are in the [test map](tests.md).
