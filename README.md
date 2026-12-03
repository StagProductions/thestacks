# The Stacks

A mobile-first personal book library built with Expo and React Native. Keep a **To Be Read** list, track books you have **Read**, and give finished books a rating.

## Run the app

1. Install Node.js (LTS) and a package manager.
2. From this directory, run `npm install`.
3. Run `npx expo start`.
4. Open the project in Expo Go, or launch an iOS/Android simulator from the Expo terminal.

## Features

- Separate All books, To read, and Read shelves.
- Add books manually or scan ISBN-10/ISBN-13 barcodes with the device camera.
- Look up book details by ISBN through Open Library; cover images load from Open Library when available.
- Duplicate warning by ISBN, or by matching title and author.
- Rate read books from one to five stars; move books between shelves.
- Search across title, author, genre, and ISBN; sort by title, author, genre, or rating.
- Persist your collection locally on the device with AsyncStorage.

## Data and privacy

Your library is stored on the device. ISBN lookups use the public Open Library Search API, and cover images are loaded from Open Library. There is no account or cloud sync in this first version, so the collection does not automatically transfer between devices. Back up or export is a good next addition.

## Notes

Camera scanning requires camera permission and a physical device for the best experience. The app can still be used by entering book details manually when a lookup has no match or the network is unavailable.
