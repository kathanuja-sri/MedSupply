import os
import sys
import zipfile


def package_source(root_dir: str, out_path: str) -> None:
    root = os.path.abspath(root_dir)
    out = os.path.abspath(out_path)
    skip_dirs = {'node_modules', 'dist', '.git', '.aistudio', '__pycache__'}
    skip_files = {'.env', 'medsupply.db', 'medsupply.db-wal', 'medsupply.db-shm'}

    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in skip_dirs]
            for fname in filenames:
                if fname in skip_files or fname.endswith('.db') or fname.endswith('.db-wal') or fname.endswith('.db-shm') or fname.endswith('.zip'):
                    continue
                full = os.path.join(dirpath, fname)
                rel = os.path.relpath(full, root)
                zf.write(full, os.path.join('project-medsupply', rel))


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.stderr.write('Usage: package_zip.py <root_dir> <out_zip_path>\n')
        sys.exit(1)
    package_source(sys.argv[1], sys.argv[2])
