from ingestion.sources.accdb import probe_accdb_support
from ingestion.sources.excel import probe_excel_support
from ingestion.sources.forklift import probe_forklift_support


def main() -> None:
    print("[ingestion] booting")
    print(f"[ingestion] excel support: {probe_excel_support()}")
    print(f"[ingestion] accdb support: {probe_accdb_support()}")
    print(f"[ingestion] forklift support: {probe_forklift_support()}")


if __name__ == "__main__":
    main()
