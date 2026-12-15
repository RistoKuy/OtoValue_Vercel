# Preprocessor kategorikal bersama untuk pipeline training dan inferensi.

from __future__ import annotations

from typing import Any

import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin


class CategoricalPreprocessor(BaseEstimator, TransformerMixin):
    # Pertahankan input tabular sambil menetapkan dtype pandas.Categorical yang stabil.

    def __init__(self, features: list[str], categorical_features: list[str]) -> None:
        self.features = features
        self.categorical_features = categorical_features

    def fit(self, X: pd.DataFrame, y: Any = None) -> "CategoricalPreprocessor":
        # Pelajari kategori unik non-null untuk setiap fitur kategorikal.
        frame = X.loc[:, self.features]
        self.categories_ = {
            feature: list(frame[feature].dropna().unique())
            for feature in self.categorical_features
        }
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        # Konversi kolom kategorikal ke kategori terpelajar, petakan nilai asing ke pd.NA.
        frame = X.loc[:, self.features].copy()
        for feature in self.categorical_features:
            categories = self.categories_[feature]
            values = frame[feature].where(frame[feature].isin(categories), pd.NA)
            frame[feature] = pd.Series(pd.Categorical(values, categories=categories), index=frame.index)
        return frame

    def get_feature_names_out(self, input_features: Any = None) -> list[str]:
        # Kembalikan daftar nama fitur output secara berurutan.
        return list(self.features)
