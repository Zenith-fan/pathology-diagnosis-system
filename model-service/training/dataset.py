from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

import torch
from PIL import Image
from torch.utils.data import DataLoader, Dataset, WeightedRandomSampler
from torchvision import transforms

from training.config import DataConfig, TrainingConfig, load_training_config
from training.manifest import ManifestRecord, build_manifest


class BreakHisDataset(Dataset[dict[str, Any]]):
    def __init__(
        self,
        records: list[ManifestRecord],
        data_root: Path,
        transform: Callable[[Image.Image], torch.Tensor],
    ) -> None:
        if not records:
            raise ValueError("records must not be empty")
        self.records = records
        self.data_root = data_root
        self.transform = transform

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, index: int) -> dict[str, Any]:
        record = self.records[index]
        image_path = self.data_root / record.relative_path
        with Image.open(image_path) as image:
            rgb_image = image.convert("RGB")
            image_tensor = self.transform(rgb_image)
        return {
            "image": image_tensor,
            "label": torch.tensor(record.label, dtype=torch.long),
            "patient_id": record.patient_id,
            "relative_path": record.relative_path,
            "split": record.split,
        }


@dataclass(frozen=True)
class DataBundle:
    loaders: dict[str, DataLoader]
    manifest_summary: dict[str, Any]


def build_transform(data: DataConfig, training: bool) -> Callable[[Image.Image], torch.Tensor]:
    operations: list[Callable[[Image.Image], Any]] = [
        transforms.Resize((data.image_size, data.image_size))
    ]
    if training and data.augmentation.enabled:
        if data.augmentation.horizontal_flip:
            operations.append(transforms.RandomHorizontalFlip(p=0.5))
        if data.augmentation.vertical_flip:
            operations.append(transforms.RandomVerticalFlip(p=0.5))
        if data.augmentation.rotation_degrees > 0:
            operations.append(
                transforms.RandomRotation(degrees=data.augmentation.rotation_degrees)
            )
        if data.augmentation.color_jitter > 0:
            amount = data.augmentation.color_jitter
            operations.append(
                transforms.ColorJitter(
                    brightness=amount,
                    contrast=amount,
                    saturation=amount,
                    hue=min(amount, 0.05),
                )
            )
    operations.extend(
        [
            transforms.ToTensor(),
            transforms.Normalize(
                mean=data.normalization_mean,
                std=data.normalization_std,
            ),
        ]
    )
    return transforms.Compose(operations)


def _make_loader(
    dataset: BreakHisDataset,
    batch_size: int,
    shuffle: bool,
    sampler: WeightedRandomSampler | None,
    data: DataConfig,
) -> DataLoader:
    kwargs: dict[str, Any] = {
        "batch_size": batch_size,
        "shuffle": shuffle if sampler is None else False,
        "sampler": sampler,
        "num_workers": data.num_workers,
        "pin_memory": data.pin_memory,
        "drop_last": False,
        "persistent_workers": data.num_workers > 0,
    }
    if data.num_workers > 0:
        kwargs["prefetch_factor"] = 2
    return DataLoader(dataset, **kwargs)


def _build_weighted_sampler(records: list[ManifestRecord], seed: int) -> WeightedRandomSampler:
    counts = {label: sum(record.label == label for record in records) for label in (0, 1)}
    missing = [label for label, count in counts.items() if count == 0]
    if missing:
        raise ValueError(f"Training split is missing a class: {missing}")
    sample_weights = [1.0 / counts[record.label] for record in records]
    generator = torch.Generator()
    generator.manual_seed(seed)
    return WeightedRandomSampler(
        weights=sample_weights,
        num_samples=len(sample_weights),
        replacement=True,
        generator=generator,
    )


def build_dataloaders(config: TrainingConfig) -> DataBundle:
    records, summary = build_manifest(config.data)
    records_by_split = {
        split: [record for record in records if record.split == split]
        for split in ("train", "val", "test")
    }
    loaders: dict[str, DataLoader] = {}

    for split in ("train", "val", "test"):
        dataset = BreakHisDataset(
            records=records_by_split[split],
            data_root=config.data.root,
            transform=build_transform(config.data, training=split == "train"),
        )
        sampler = None
        if (
            split == "train"
            and config.data.class_balance.enabled
            and config.data.class_balance.strategy == "weighted_sampler"
        ):
            sampler = _build_weighted_sampler(records_by_split[split], config.seed)
        loaders[split] = _make_loader(
            dataset=dataset,
            batch_size=(
                config.data.train_batch_size
                if split == "train"
                else config.data.eval_batch_size
            ),
            shuffle=split == "train",
            sampler=sampler,
            data=config.data,
        )

    return DataBundle(loaders=loaders, manifest_summary=summary)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Smoke-test the BreakHis DataLoader.")
    parser.add_argument("--config", required=True, help="Path to the training YAML config.")
    parser.add_argument("--split", choices=("train", "val", "test"), default="train")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    config = load_training_config(args.config)
    bundle = build_dataloaders(config)
    batch = next(iter(bundle.loaders[args.split]))
    print(f"DataLoader smoke test PASSED for split={args.split}")
    print(f"images={bundle.manifest_summary['total_images']}")
    print(f"batch_images_shape={tuple(batch['image'].shape)}")
    print(f"batch_labels_shape={tuple(batch['label'].shape)}")
    print(f"first_patient_id={batch['patient_id'][0]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
