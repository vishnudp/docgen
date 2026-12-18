# What this tool can do

It takes a software feature from a Jira issue, or from files that you upload, to approved, published documentation, and then checks whether the code really does what was asked. It uses what your team already has: Jira issues, Confluence pages, files and the code. The statements name their sources, and people approve every important step.

```mermaid
flowchart LR
  A("Project") --> B("Features")
  B --> C("Sources")
  C --> D("Requirements")
  D --> E("Documents")
  E --> F("Publish")
  D --> G("GAP analysis")
  E -.-> H("User Manual and Gap Analysis with Playwright")
```

## From the project to the GAP analysis

### 1. Create the project

- Create any number of projects. Each has its own features, sources, people and settings
- Choose the quarters, the sources to connect, the models and the docs site
- **Readiness check:** the tool tests the connection to Jira, Confluence, GitHub and Postman, and tests each model with a small task. It says which model will do which work, and what is missing
- Invite people and give them roles. Archive or delete a project when it is finished

### 2. Choose the features

- See every quarter of the project and how many of its features are in your list
- List the features of a quarter from Jira, with their stories and tasks, and tick the ones you want
- Or paste names, Jira keys or links, or import a file
- Work on several features in one run
- Find duplicates, and ask you when several Jira issues fit a name
- See what documentation exists already, and choose for each feature: create, update or skip
- Choose the documents for each feature, with a recommendation
- Choose for each feature, or for all at once: read Jira and Confluence, or use only files that you upload
- Start without a Jira issue for a topic such as deployment, security or architecture

### 3. Collect and approve the sources

- Follow the links in Jira to Confluence pages, stories, linked issues and attachments
- Read nothing from Jira and Confluence for a feature that uses uploaded files only. The next run starts with the same files
- Add your own links, or upload PDF, Word, text, Markdown, HTML and image files
- Read scanned PDFs and photos of pages, in English and Hindi, on your own server, and show the page beside the text so that you can check it
- Read your Swagger (OpenAPI) page or file, and Postman collections, for the API documentation
- Add several code repositories, such as frontend, backend and mobile, each on the branch you choose
- Show what is missing for the documents you want
- **Approval (Gate A):** a person approves the sources. Their versions are then fixed, so everybody knows what the documents are based on

### 4. Find and approve the requirements

- Read all sources and divide them into numbered parts that can be quoted
- Find the requirements, give each a number, and join duplicates
- Show where two sources contradict each other, and what is still an open question
- **Approval (Gate B):** a person accepts, changes or rejects requirements, and decides each contradiction

### 5. Analyse the code

- Read the code of the feature and find endpoints, data models and calls between services
- Build an API description (OpenAPI) from it, compare it with Swagger and Postman, and draw how the parts are connected
- **Approval (Gate C):** a technical person checks the architecture. You can switch this step off

### 6. Write the documents

| Document | Answers | Mainly for |
|---|---|---|
| Overview summary | What is it, who is it for, how did it develop? | Everybody |
| Key links | Where are the issues, pages and repositories? | The team |
| SRS | What must it do? | Product, testing |
| API documentation | Which endpoints are there? | Developers, partners |
| Context diagrams | What is connected with what? | Architects, new colleagues |
| HLD | How is it built, at a high level? | Architects |
| LLD | How is it built, in detail? | Developers |
| SDD | How does the design meet each requirement? | Developers, reviewers |
| User manual | How do I use it? | End users |

You choose which of them you want for each feature. You can also define document types of your own, with your own sections.

Besides this, the tool can:

- Draw the diagrams in the documents
- Say "Not stated in the approved sources" when something is missing, so that nobody takes a guess for a fact
- Follow a master prompt that you can read and change, for all features, one feature or one section
- Write several documents in one go, or only a single one, with progress on the screen

### 7. Check, correct and approve

- Check each document for missing sources, unknown requirement numbers and endpoints that are not in the code, and compare the documents with each other
- **Edit any document directly:** text, lists, table rows and sections. No model is needed
- Write one document again, with your comment on what should change. The app asks first and says what has changed. Without a change, no model is called
- Choose which code a document is written from, for example only the frontend. This is optional
- Keep every version, so that you can always go back
- **Approval (Gate D):** a person approves each document, or asks for changes

### 8. Publish

- **Docs site:** a website with search and a menu that you arrange. You choose which version is shown. It opens in a window of its own, beside your work
- **Public site:** a separate site that contains only the approved documents you release, with the logo of your organisation. Each project has its own address. With several organisations the address names the organisation and the project, and old links go on working
- **Confluence and GitHub:** write chosen versions as Confluence pages, or open a pull request in GitHub
- **Download** as HTML, Markdown or a zip file

### 9. GAP analysis: is it in the code?

- Compare every approved requirement with the code of one or more repositories
- Give each a result: implemented, partly implemented, not found in code, or cannot be verified. Where code was found, it shows the place
- Check only the most important requirements, or all. Stop and continue at any time
- Choose each time: without Playwright, or with it. With it, each requirement is also looked up on the screens of the running portal
- Change a result by hand, with a reason
- Prepare a ticket for a gap, with title, acceptance criteria, and code and screen evidence. A person checks and sends it, to Jira or to another ticketing tool. The app never creates one by itself
- Find similar Jira tickets that are open, and link one instead
- Dismiss a result as a false positive or as not needed, with a reason. It is shown again in the next run
- Put the results into the SDD as a new draft, and download them as a report

### 10. See the running portal (optional)

- Open the portal with Playwright and read its screens, as a visitor or signed in with a test account. You sign in inside the app, also with a robot check or a one-time code, or in a Chrome window on the computer where the app runs. An administrator or a documentation lead does this once for each role
- Add **User Manual/Gap Analysis with Playwright**: a separate document with a picture, the fields and the buttons of each screen, and each requirement in the code and on the portal. No step of the pipeline runs again. Everybody who reads it in the docs site sees these GAP results; the public site leaves them out
- Check the screens: pages that do not open, failed requests, and API calls that are not in the code
- Switch it on or off for each feature, for each purpose, and for each portal and role. All other documents are written without it

### 11. Keep it up to date

- Notice when a Jira issue, a page or the code has changed since the documents were written, and name the documents it affects
- Show who approved what and when
- Change any finished step later. The steps after it are marked as outdated, and nothing is deleted

## For the whole installation

- **Organisations:** several organisations can share one installation. Each has its own projects, people, documents and connections, and sees nothing of the others. An administrator of the platform adds, edits and deletes them, sets limits for projects, people, tokens and steps at the same time, chooses their models, and can pause them
- **One order everywhere:** platform, organisation, project. The top of the screen names each level and shows where you are, and the menu follows
- **Logo:** each organisation has its own, in the app, on its docs sites and on its public site
- **Menu of each project:** an administrator of the organisation switches off what a project does not need, such as the pipeline or the GAP analysis
- **More models:** the administrator of the platform adds models in the app: one that runs on the server, also by downloading it, one on another server of your own, or an online service. An organisation can add an online service with its own key. Each project still decides whether text may leave the server
- **Connections:** each organisation connects its own Jira, Confluence, GitHub, Postman and ticketing tool in the app. Tokens are kept encrypted
- **People:** accounts with a password, and five standard roles from reader to administrator. You decide what each role may do, and add your own, for the whole organisation or for one project. Readers see approved documents only
- **Models:** local models on your own computer, so that the texts do not go to an online model. Online models are possible if you allow them, and you can choose another model for each task
- **Usage and cost:** how many tokens each feature, document and section used, why, and what it would cost with GPT, Gemini or Claude
- **Help:** a guide for users, and a deployment guide for administrators of the platform

## What people still decide

The app prepares, people decide. This is on purpose.

| A person | Because |
|---|---|
| Chooses and approves the sources | A wrong source gives a wrong document |
| Approves requirements and settles contradictions | Only the team knows which one is valid |
| Reads every document before approval | A model can misunderstand a source, also when the source is named |
| Checks the results of the GAP analysis | A model can miss code that is there |
| Sends each ticket, links one, or dismisses the result | A wrong ticket costs the time of a whole team |
| Chooses what readers see | Nothing appears in public by itself |

## What it does not do

- It does not write or change code, and does not change existing Jira issues. It creates a Jira ticket only when a person sends it.
- It does not invent what nobody has written down. Thin sources give thin documents.
- It does not prove that a screen works. With Playwright it shows what is on the screens, and presses only what you wrote down.
- It does not replace the review by someone who knows the feature.
- It does not update documents by itself when something changes. It tells you, and you decide.

## How long it takes

That depends on the model and the computer. These are measured values for one large feature with a small model on a laptop without a graphics card:

| Work | Time |
|---|---|
| Write 8 documents | About 4 hours |
| Correct a text yourself | At once, no model is needed |

With a graphics card or an online model it should be much faster. We have not measured that yet.

## What has been tried, and what has not

| In use with real data | Built, but not yet used with a real account |
|---|---|
| Jira, Confluence pages and attachments, GitHub code | Writing pages to Confluence |
| All nine documents and the diagrams | Pull request in GitHub |
| GAP analysis | Rovo and other online models |
| Versions, approval, docs site, accounts | Swagger links and files, and Postman collections, as a source |
| Local models with Ollama | Document types of your own |
| | Creating tickets in Jira or another tool |
| | Several organisations, each with its own connections |
| | Roles that you change or add yourself |
| | Adding models in the app: downloading one, a server of your own, an online service |
| | Features that use uploaded files only |
| | Playwright: tried on the iGOT development portal as a visitor. Screens behind its sign-in are not tried yet |

## Pilot first, then the whole organisation

The tool is ready for a pilot. Sign-in with the account of your organisation, several servers at the same time and monitoring are not built yet. They follow when the pilot is approved.
