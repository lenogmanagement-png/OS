// Dummy Personal Workspace tasks and notifications for the tutorial sandbox.
// Same shapes as GET /api/workspace/tasks and GET /api/notifications.
/* eslint-disable */
export const TUTORIAL_WORKSPACE_TASKS = {
  "categories": [
    {
      "key": "po_pending",
      "label": "New SRF — PO Pending",
      "count": 2,
      "color": "purple",
      "icon": "po",
      "stage": 3,
      "items": [
        {
          "id": 900102,
          "srfReference": "SRF-DEMO-002",
          "ctrNumber": "CTR-DEMO-0001-M",
          "description": "DEMO Heat exchanger cleaning crew",
          "daysWaiting": 7
        },
        {
          "id": 900103,
          "srfReference": "SRF-DEMO-003",
          "ctrNumber": "CTR-DEMO-0001-M",
          "description": "DEMO Valve servicing support",
          "daysWaiting": 11
        }
      ]
    },
    {
      "key": "job_pending",
      "label": "Job Progress Pending",
      "count": 1,
      "color": "blue",
      "icon": "job",
      "stage": 4,
      "items": [
        {
          "id": 900201,
          "srfReference": "SRF-DEMO-101",
          "ctrNumber": "CTR-DEMO-0002-S",
          "description": "DEMO Scaffolding erection, Unit 2",
          "daysWaiting": 15
        }
      ]
    },
    {
      "key": "submission_pending",
      "label": "Submission Pending",
      "count": 0,
      "color": "pink",
      "icon": "submission",
      "stage": 6,
      "items": []
    },
    {
      "key": "mcs_approval",
      "label": "MCS Pending Approval",
      "count": 0,
      "color": "orange",
      "icon": "approval",
      "stage": 4,
      "items": []
    },
    {
      "key": "quotation_pending",
      "label": "Quotation Pending",
      "count": 1,
      "color": "purple",
      "icon": "quotation",
      "stage": 2,
      "items": [
        {
          "id": 900103,
          "srfReference": "SRF-DEMO-003",
          "ctrNumber": "CTR-DEMO-0001-M",
          "description": "DEMO Valve servicing support",
          "daysWaiting": 19
        }
      ]
    },
    {
      "key": "invoice_pending",
      "label": "Pending Invoice",
      "count": 0,
      "color": "pink",
      "icon": "invoice",
      "stage": 5,
      "items": []
    },
    {
      "key": "payment_pending",
      "label": "Payment Pending",
      "count": 0,
      "color": "rose",
      "icon": "payment",
      "stage": 6,
      "items": []
    }
  ]
};

export const TUTORIAL_NOTIFICATIONS = {
  "items": [
    {
      "id": "cm-pending-closure",
      "moduleKey": "contract_management",
      "moduleLabel": "Contract Management",
      "severity": "warning",
      "title": "1 SRF pending closure",
      "detail": "DEMO: the job is past its end date but the SRF submission is not Complete.",
      "count": 1,
      "href": "/contracts/900001"
    }
  ],
  "modules": [
    "contract_management",
    "hr_administration",
    "oebt",
    "operation_report",
    "facility_management",
    "system"
  ]
};
