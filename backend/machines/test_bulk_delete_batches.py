"""Tests for Simple Tab bulk-import batch history/undo and range-selection bulk delete."""

from django.contrib.auth.models import User
from rest_framework.test import APIClient, APITestCase

from accounts.models import UserProfile
from machines.models import Factory, FactoryTab, FactoryTabBulkBatch, FactoryTabInput, FactoryTabRecord


class SimpleTabBulkBatchAndDeleteTests(APITestCase):
    def setUp(self):
        self.factory = Factory.objects.create(name="کارخانه تست")
        self.tab = FactoryTab.objects.create(
            factory=self.factory,
            name="تب تست",
            key="test_bulk_tab",
            tab_type="simple",
            line_mode="disabled",
            contractor_mode="disabled",
            hour_mode="disabled",
        )
        self.other_tab = FactoryTab.objects.create(
            factory=self.factory,
            name="تب دیگر",
            key="other_tab",
            tab_type="simple",
            line_mode="disabled",
            contractor_mode="disabled",
            hour_mode="disabled",
        )
        FactoryTabInput.objects.create(
            tab=self.tab,
            key="tonnage",
            name="تناژ",
            input_type="number",
        )
        FactoryTabInput.objects.create(
            tab=self.other_tab,
            key="tonnage",
            name="تناژ",
            input_type="number",
        )

        self.admin = User.objects.create_superuser("adm_bulk", "adm@example.com", "pass1234")
        self.viewer = User.objects.create_user("view_bulk", "v@example.com", "pass1234")
        UserProfile.objects.update_or_create(
            user=self.viewer,
            defaults={"role": "viewer", "factory": self.factory},
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_bulk_create_tracks_single_batch_across_chunks_and_deletes_latest(self):
        # Batch 1 across two chunks sharing batch_id
        r1 = self.client.post(
            "/api/factory-tab-records/bulk/",
            {
                "tab": self.tab.id,
                "source": "excel",
                "batch_label": "farvardin.xlsx",
                "rows": [
                    {"date_from": "2025-03-21", "date_to": "2025-03-21", "inputs": {"tonnage": 100}},
                    {"date_from": "2025-03-22", "date_to": "2025-03-22", "inputs": {"tonnage": 120}},
                ],
            },
            format="json",
        )
        self.assertEqual(r1.status_code, 201)
        b1_id = r1.data["batch_id"]
        self.assertIsNotNone(b1_id)

        r1b = self.client.post(
            "/api/factory-tab-records/bulk/",
            {
                "tab": self.tab.id,
                "batch_id": b1_id,
                "source": "excel",
                "batch_label": "farvardin.xlsx",
                "rows": [
                    {"date_from": "2025-03-23", "date_to": "2025-03-23", "inputs": {"tonnage": 130}},
                ],
            },
            format="json",
        )
        self.assertEqual(r1b.status_code, 201)
        self.assertEqual(r1b.data["batch_id"], b1_id)

        # Batch 2 (manual)
        r2 = self.client.post(
            "/api/factory-tab-records/bulk/",
            {
                "tab": self.tab.id,
                "source": "manual",
                "rows": [
                    {"date_from": "2025-04-01", "date_to": "2025-04-01", "inputs": {"tonnage": 200}},
                    {"date_from": "2025-04-02", "date_to": "2025-04-02", "inputs": {"tonnage": 210}},
                ],
            },
            format="json",
        )
        self.assertEqual(r2.status_code, 201)
        b2_id = r2.data["batch_id"]
        self.assertNotEqual(b1_id, b2_id)

        # List batches: newest first (b2 then b1)
        lst = self.client.get(f"/api/factory-tab-records/bulk-batches/?tab={self.tab.id}")
        self.assertEqual(lst.status_code, 200)
        self.assertEqual(lst.data["count"], 2)
        self.assertEqual(lst.data["results"][0]["id"], b2_id)
        self.assertEqual(lst.data["results"][0]["remaining_count"], 2)
        self.assertEqual(lst.data["results"][1]["id"], b1_id)
        self.assertEqual(lst.data["results"][1]["remaining_count"], 3)
        self.assertEqual(lst.data["results"][1]["label"], "farvardin.xlsx")

        # Delete latest batch (b2)
        del_latest = self.client.post(
            "/api/factory-tab-records/delete-bulk-batch/",
            {"tab": self.tab.id, "batch_id": "latest"},
            format="json",
        )
        self.assertEqual(del_latest.status_code, 200)
        self.assertEqual(del_latest.data["batch_id"], b2_id)
        self.assertEqual(del_latest.data["deleted_count"], 2)
        self.assertEqual(FactoryTabRecord.objects.filter(tab=self.tab).count(), 3)
        self.assertFalse(FactoryTabBulkBatch.objects.filter(pk=b2_id).exists())

    def test_matching_ids_date_range_and_selective_bulk_delete(self):
        self.client.post(
            "/api/factory-tab-records/bulk/",
            {
                "tab": self.tab.id,
                "rows": [
                    {"date_from": "2025-03-10", "date_to": "2025-03-10", "inputs": {"tonnage": 10}},
                    {"date_from": "2025-03-21", "date_to": "2025-03-21", "inputs": {"tonnage": 20}},
                    {"date_from": "2025-03-25", "date_to": "2025-03-25", "inputs": {"tonnage": 30}},
                    {"date_from": "2025-03-28", "date_to": "2025-03-28", "inputs": {"tonnage": 40}},
                ],
            },
            format="json",
        )
        other_rec = FactoryTabRecord.objects.create(
            tab=self.other_tab,
            date_from="2025-03-25",
            date_to="2025-03-25",
            inputs={"tonnage": 99},
        )

        # Fetch all matching IDs inside date range 2025-03-20..2025-03-31
        m = self.client.get(
            f"/api/factory-tab-records/matching-ids/?tab={self.tab.id}&date_from=2025-03-20&date_to=2025-03-31"
        )
        self.assertEqual(m.status_code, 200)
        self.assertEqual(m.data["count"], 3)
        range_ids = m.data["ids"]

        # Unselect one record and attempt cross-tab deletion (must ignore other_tab ID!)
        to_delete = range_ids[:2] + [other_rec.id]
        res = self.client.post(
            "/api/factory-tab-records/bulk-delete/",
            {"tab": self.tab.id, "ids": to_delete},
            format="json",
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["deleted_count"], 2)
        # 2 remaining in self.tab (2025-03-10 + the 1 unselected in range), and other_rec untouched!
        self.assertEqual(FactoryTabRecord.objects.filter(tab=self.tab).count(), 2)
        self.assertTrue(FactoryTabRecord.objects.filter(pk=other_rec.id).exists())

    def test_viewer_cannot_bulk_delete_or_delete_batch(self):
        r = self.client.post(
            "/api/factory-tab-records/bulk/",
            {
                "tab": self.tab.id,
                "rows": [{"date_from": "2025-03-21", "date_to": "2025-03-21", "inputs": {"tonnage": 50}}],
            },
            format="json",
        )
        rec_id = r.data["results"][0]["id"]
        batch_id = r.data["batch_id"]

        viewer_client = APIClient()
        viewer_client.force_authenticate(user=self.viewer)

        d1 = viewer_client.post(
            "/api/factory-tab-records/bulk-delete/",
            {"tab": self.tab.id, "ids": [rec_id]},
            format="json",
        )
        self.assertEqual(d1.status_code, 403)

        d2 = viewer_client.post(
            "/api/factory-tab-records/delete-bulk-batch/",
            {"tab": self.tab.id, "batch_id": batch_id},
            format="json",
        )
        self.assertEqual(d2.status_code, 403)
        self.assertEqual(FactoryTabRecord.objects.filter(tab=self.tab).count(), 1)
