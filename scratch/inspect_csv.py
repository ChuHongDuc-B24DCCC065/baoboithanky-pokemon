import csv, json, os, sys

csv_path = os.path.abspath('temp/FirstGenPokemon.csv')

# Read header and first data row using csv.reader
with open(csv_path, newline='', encoding='utf-8') as f:
    reader = csv.reader(f)
    header = next(reader)
    # Strip whitespace around each column name
    header = [h.strip() for h in header]
    first_row = next(reader)
    # Also strip whitespace from values (though values likely have none)
    first_row = [v.strip() for v in first_row]

# 1. Number of fields
num_header_fields = len(header)
num_first_row_fields = len(first_row)
print(f"Header fields count: {num_header_fields}")
print(f"First data row fields count: {num_first_row_fields}")

# 2. Find indices for columns Base_Total to Speed inclusive
cols_of_interest = ['Base_Total', 'HP', 'Attack', 'Defense', 'Special', 'Speed']
indices = {}
for col in cols_of_interest:
    if col in header:
        indices[col] = header.index(col)
    else:
        print(f"Column {col} not found in header")

print('--- Index mapping (Base_Total to Speed) ---')
for col in cols_of_interest:
    idx = indices.get(col)
    if idx is not None:
        value = first_row[idx] if idx < len(first_row) else '<missing>'
        print(f"{idx}: {col} -> {value}")

# 3. Compare field counts
if num_header_fields != num_first_row_fields:
    print('Field count mismatch between header and first data row')
else:
    print('Field count matches between header and first data row')
