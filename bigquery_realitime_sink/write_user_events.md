# Write User Events Logs

This document describes all unique types of `WriteUserEvent` logs found in the Private Preview BQ Logs.

## Unique Event Types

The following table lists all unique event types identified by `eventType` and, where applicable, `feedbackType`. Key identifying fields are highlighted in **bold** within the logs.

| Event Type | Description | Full Log |
| :--- | :--- | :--- |
| **Page Visits** | Recorded when a user visits a category page or specific agent space. | <code>{"parent":"projects/YOUR_PROJECT_NUMBER/locations/global","userEvent":{"agentspaceInfo":{"agentInfo":{"agentId":"YOUR_AGENT_ID"},"agentspacePageType":"agent"},"engine":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/engines/YOUR_GEMINI_ENTERPRISE_APP_ID","eventTime":"2026-04-13T13:52:21.461Z","eventType":<b>"view-category-page"</b>,"userInfo":{"userAgent":"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36"},"userPseudoId":"YOUR_USER_PSEUDO_ID"}}</code> |
| **Search** | Recorded when a user performs a search query. | <code>{"parent":"projects/YOUR_PROJECT_NUMBER/locations/global","userEvent":{"attributionToken":"YOUR_ATTRIBUTION_TOKEN","documents":[{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_1/branches/0/documents/YOUR_DOCUMENT_ID_1"},{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_2/branches/0/documents/YOUR_DOCUMENT_ID_2"},{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_2/branches/0/documents/YOUR_DOCUMENT_ID_3"},{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_2/branches/0/documents/YOUR_DOCUMENT_ID_4"},{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_2/branches/0/documents/YOUR_DOCUMENT_ID_5"},{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_2/branches/0/documents/YOUR_DOCUMENT_ID_6"},{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_2/branches/0/documents/YOUR_DOCUMENT_ID_7"},{"name":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/dataStores/YOUR_DATA_STORE_ID_2/branches/0/documents/YOUR_DOCUMENT_ID_8"}],"engine":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/engines/YOUR_GEMINI_ENTERPRISE_APP_ID","eventType":<b>"search"</b>,"searchInfo":{"offset":0,"searchQuery":"hi"},"userPseudoId":"YOUR_USER_PSEUDO_ID"},"writeAsync":true}</code> |
| **Click on Like Button** | Recorded when a user provides positive feedback (LIKE). | <code>{"parent":"projects/YOUR_PROJECT_NUMBER/locations/global","userEvent":{"engine":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/engines/YOUR_GEMINI_ENTERPRISE_APP_ID","eventTime":"2026-04-13T13:52:23.992Z","eventType":<b>"add-feedback"</b>,"feedback":{"conversationInfo":{"assistToken":"YOUR_ASSIST_TOKEN","session":"collections/default_collection/engines/YOUR_GEMINI_ENTERPRISE_APP_ID/sessions/YOUR_SESSION_ID"},"feedbackSource":"GOOGLE_WEBAPP","feedbackType":<b>"LIKE"</b>,"llmModelVersion":"stable","reasons":["REASON_UNSPECIFIED"]},"userInfo":{"userAgent":"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36"},"userPseudoId":"YOUR_USER_PSEUDO_ID"}}</code> |
| **Click on Dislike Button** | Recorded when a user provides negative feedback (DISLIKE), potentially with comments. | <code>{"parent":"projects/YOUR_PROJECT_NUMBER/locations/global","userEvent":{"engine":"projects/YOUR_PROJECT_NUMBER/locations/global/collections/default_collection/engines/YOUR_GEMINI_ENTERPRISE_APP_ID","eventTime":"2026-04-13T13:55:01.962Z","eventType":<b>"add-feedback"</b>,"feedback":{"comment":"test comment! 123","conversationInfo":{"assistToken":"YOUR_ASSIST_TOKEN","session":"collections/default_collection/engines/YOUR_GEMINI_ENTERPRISE_APP_ID/sessions/YOUR_SESSION_ID"},"feedbackSource":"GOOGLE_WEBAPP","feedbackType":<b>"DISLIKE"</b>,"llmModelVersion":"stable","reasons":["REASON_UNSPECIFIED"]},"userInfo":{"userAgent":"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36"},"userPseudoId":"YOUR_USER_PSEUDO_ID"}}</code> |

## Unique Page Visits Captured

Based on the analysis of `view-category-page` events in the logs, here are the unique pages and agents visited by users:

### General Pages
*   **home**: The main landing page.
*   **notebook-lm**: The NotebookLM interface.
*   **agent_gallery**: The gallery where users can browse available agents.
*   **deep-research**: The Deep Research feature interface.
*   **idea-generation**: The Idea Generation workspace.

### Specific Agent Pages (Applicable only to our Argolis project; Noting it down here for general reference)
The following unique agents have been visited (listed by name when available):
*   **Credit Card Customer Care Expert**
*   **GCP to AWS Return Path Expert**
*   **Movie Information Retriever**
*   **A2A Movie Expert**
*   **Movie Expert**
*   **Calendar Agent**
*   **Story to Python Game Creator**
*   **calculator_agent**
*   **BigQuery Customer Support**
*   **Invoice Question Answering**
*   **Mathematical Calculator**
*   **Home Interior Advisor**
*   **QNA**
*   **Customer Support Assistant**
*   **Infra Helper**
*   **Python Unit Test Generator**
*   **Research And Content Generator**
*   **Unit Converter**
*   **Named Entity Recognizer**
*   **Answer Document Questions**
