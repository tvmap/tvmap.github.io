"""Unit tests for the TVMap Python graph, clustering, layout, and export pipeline."""

from __future__ import annotations

import json
import math
import tempfile
import unittest
from pathlib import Path

from pipeline.build_graph import build_similarity_graph, classify_animation, cluster_graph
from pipeline.export_json import export_static_bundles
from pipeline.layout_graph import compute_galaxy_layout, compute_node_radii
from pipeline.sample_fixture import get_sample_shows


class PipelineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.shows = get_sample_shows()
        self.shows_by_id = {int(s["id"]): s for s in self.shows}

    def test_animation_classification(self) -> None:
        # Breaking Bad -> live-action (0)
        self.assertEqual(classify_animation(self.shows_by_id[1396]), 0)
        # Rick and Morty -> western animation (1)
        self.assertEqual(classify_animation(self.shows_by_id[60625]), 1)
        # Attack on Titan -> anime (2)
        self.assertEqual(classify_animation(self.shows_by_id[1429]), 2)
        # Alice in Borderland -> Japanese live-action (0), not anime
        self.assertEqual(classify_animation(self.shows_by_id[110534]), 0)

    def test_graph_edges_reciprocity_and_bounds(self) -> None:
        G = build_similarity_graph(self.shows)
        self.assertEqual(G.number_of_nodes(), len(self.shows))
        self.assertGreater(G.number_of_edges(), len(self.shows))

        # Breaking Bad <-> Better Call Saul should be a strong mutual edge
        self.assertTrue(G.has_edge(1396, 60059))
        edge_data = G[1396][60059]
        self.assertTrue(edge_data["is_mutual"])
        self.assertGreater(edge_data["weight"], 0.4)

        # Every edge weight must stay normalized in [0.05, 1.0]
        for _, _, data in G.edges(data=True):
            self.assertGreaterEqual(data["weight"], 0.05)
            self.assertLessEqual(data["weight"], 1.0)

    def test_louvain_clustering_and_cohesion(self) -> None:
        G = build_similarity_graph(self.shows)
        node_to_cluster, clusters = cluster_graph(G, self.shows_by_id, resolution=1.15, min_cluster_size=6)

        self.assertEqual(len(node_to_cluster), len(self.shows))
        self.assertGreaterEqual(len(clusters), 4)
        self.assertLessEqual(len(clusters), 10)

        # Tight pairs should land in the same cluster
        self.assertEqual(node_to_cluster[1396], node_to_cluster[60059])  # Breaking Bad & Better Call Saul
        self.assertEqual(node_to_cluster[2316], node_to_cluster[8592])   # The Office & Parks and Rec
        self.assertEqual(node_to_cluster[1399], node_to_cluster[94997])  # GoT & House of the Dragon
        self.assertEqual(node_to_cluster[1429], node_to_cluster[31911])  # AoT & FMA:B

        # Distinct themes should separate into different clusters
        self.assertNotEqual(node_to_cluster[1396], node_to_cluster[2316])  # Breaking Bad vs The Office

        # Every cluster must have a unique non-empty name
        names = [c["name"] for c in clusters]
        self.assertEqual(len(names), len(set(names)))
        for name in names:
            self.assertTrue(name.strip())

    def test_hierarchical_layout_and_export(self) -> None:
        G = build_similarity_graph(self.shows)
        node_to_cluster, clusters = cluster_graph(G, self.shows_by_id, resolution=1.15, min_cluster_size=6)
        radii = compute_node_radii(self.shows_by_id)
        coords, enriched_clusters = compute_galaxy_layout(G, node_to_cluster, clusters, self.shows_by_id, radii)

        self.assertEqual(len(coords), len(self.shows))
        for sid, (x, y) in coords.items():
            self.assertTrue(math.isfinite(x) and math.isfinite(y), f"Non-finite coord for {sid}")
            self.assertLess(abs(x), 4000.0)
            self.assertLess(abs(y), 4000.0)

        for c in enriched_clusters:
            self.assertGreater(c["r"], 0)

        with tempfile.TemporaryDirectory() as tmpdir:
            paths = export_static_bundles(
                G,
                self.shows_by_id,
                node_to_cluster,
                enriched_clusters,
                coords,
                radii,
                output_dir=Path(tmpdir),
                source_label="sample",
            )
            graph_doc = json.loads(paths["graph"].read_text(encoding="utf-8"))
            details_doc = json.loads(paths["details"].read_text(encoding="utf-8"))
            manifest_doc = json.loads(paths["manifest"].read_text(encoding="utf-8"))

            self.assertEqual(graph_doc["meta"]["nodeCount"], len(self.shows))
            self.assertEqual(len(graph_doc["nodes"]), len(self.shows))
            self.assertEqual(len(details_doc), len(self.shows))
            self.assertEqual(manifest_doc["clusterCount"], len(enriched_clusters))
            self.assertIn("genres", graph_doc["dictionaries"])
            self.assertIn("topNetworks", graph_doc["dictionaries"])


if __name__ == "__main__":
    unittest.main()
