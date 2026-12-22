"""python ml/test_fill_catalog.py: the rules that keep wrong titles out."""

from fill_catalog import SMALL_COVER, believable_date, problem, same_author, same_book

SAME = [
    ('Blue Angel, The (Blaue Engel, Der)', '1930-01-01', ['The Blue Angel'], '1930-04-01'),
    ('Seven (a.k.a. Se7en)', '1995-01-01', ['Se7en'], '1995-09-22'),
    ('Alex and Emma', '2003-01-01', ['Alex & Emma'], '2003-06-20'),
    ('Pokémon: The First Movie', '1998-01-01', ['Pokemon: The First Movie'], '1999-01-01'),
    ('Сталкер', None, ['Stalker', 'Сталкер'], '1979-05-25'),
    ('A.I.', None, ['A.I.'], None),
]
DIFFERENT = [
    ('The Martian', '2015-01-01', ['The Martian Chronicles'], '2015-01-01'),
    ('Doom', '2016-05-13', ['Doom'], '1993-12-10'),
    ('Portal', '2007-10-09', ['Portal 2'], '2007-10-09'),
    ('The', None, [''], None),
    ('千と千尋の神隠し', None, ['もののけ姫'], None),
]

for case in SAME:
    assert problem(*case) is None, case
for case in DIFFERENT:
    assert problem(*case), case
assert SMALL_COVER.sub(r'\1l/', 'https://images.gr-assets.com/books/14m/2.jpg').endswith('/books/14l/2.jpg')
assert same_book('Mockingjay (The Hunger Games, #3)', 'Mockingjay')
assert same_book('Dead Wake: The Last Crossing of the Lusitania', 'Dead Wake')
assert not same_book('Batman: Earth One, Volume 1', 'Batman: Year One')
assert not same_book('Catching Fire (The Hunger Games, #2)', 'The Hunger Games')
assert same_author(['Kurt Vonnegut Jr.'], ['Kurt Vonnegut']) and same_author(['J.K. Rowling'], ['J. K. Rowling'])
assert not same_author(['Jon Krakauer'], ['Erin Hunter']) and not same_author([], [''])
assert believable_date('2005-01-01', '1859-11-26', [1934]) is None
assert believable_date('2000-01-01', '1956-10-01', [1924]) == '1956-10-01'
assert believable_date('2000-01-01', '1956-10-01', []) is None
assert believable_date('2016-01-01', '2016-04-05', []) == '2016-04-05'
assert believable_date(None, '0800-01-01', []) is None
print('ok')
